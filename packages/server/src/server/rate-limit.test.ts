import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { once } from "node:events";
import type { Server } from "node:http";

import { checkLock, clearFailures, consumeWindow, recordFailure, resetRateLimits } from "./rate-limit.js";
import { resetCaptchas } from "./captcha.js";
import { createChallenge, solveChallenge } from "altcha-lib/v1";
import { createCanvasHttpApp } from "./http.js";
import { CanvasSession } from "../canvas/session.js";
import { SqliteStorage } from "../storage/sqlite-storage.js";
import { createUserRepository } from "./users.js";
import { hashPasswordAsync } from "./auth.js";
import { createCreditService } from "../credits/credits.js";
import type { ModelTasks } from "../models/tasks.js";
import type { PluginManager } from "../plugins/manager.js";

test("登录失败 5 次锁 1 分钟，10 次锁 5 分钟，成功后清零", () => {
    resetRateLimits();
    const t0 = 1_000_000;
    for (let i = 0; i < 4; i += 1) assert.equal(recordFailure("login:alice", t0).locked, false);
    const fifth = recordFailure("login:alice", t0);
    assert.equal(fifth.locked, true);
    assert.equal(fifth.retryAfterSeconds, 60);
    assert.equal(checkLock("login:alice", t0 + 30_000).locked, true);
    assert.equal(checkLock("login:alice", t0 + 60_000).locked, false);
    // 锁过期后继续失败，累计到 10 次改为 5 分钟
    for (let i = 0; i < 4; i += 1) recordFailure("login:alice", t0 + 60_000);
    const tenth = recordFailure("login:alice", t0 + 60_000);
    assert.equal(tenth.retryAfterSeconds, 300);
    clearFailures("login:alice");
    assert.equal(checkLock("login:alice", t0 + 60_000).locked, false);
});

test("15 分钟无新失败后计数自动清零", () => {
    resetRateLimits();
    const t0 = 1_000_000;
    for (let i = 0; i < 5; i += 1) recordFailure("login:bob", t0);
    assert.equal(checkLock("login:bob", t0 + 16 * 60_000).locked, false);
    assert.equal(recordFailure("login:bob", t0 + 16 * 60_000).locked, false);
});

test("固定窗口限流到点拒绝，窗口过期恢复", () => {
    resetRateLimits();
    const t0 = 1_000_000;
    for (let i = 0; i < 3; i += 1) assert.equal(consumeWindow("register:ip:1.2.3.4", 3, 60_000, t0).locked, false);
    const blocked = consumeWindow("register:ip:1.2.3.4", 3, 60_000, t0);
    assert.equal(blocked.locked, true);
    assert.equal(blocked.retryAfterSeconds, 60);
    assert.equal(consumeWindow("register:ip:1.2.3.4", 3, 60_000, t0 + 60_000).locked, false);
});

async function captchaProof() {
    const challenge = await createChallenge({ algorithm: "SHA-256", hmacKey: "test-secret:captcha", maxNumber: 20_000 });
    const { promise } = solveChallenge(challenge.challenge, challenge.salt, challenge.algorithm, challenge.maxnumber);
    const solution = await promise;
    if (!solution) throw new Error("challenge not solved");
    return {
        captchaPayload: Buffer.from(JSON.stringify({
            algorithm: challenge.algorithm,
            challenge: challenge.challenge,
            number: solution.number,
            salt: challenge.salt,
            signature: challenge.signature,
        })).toString("base64"),
    };
}

async function fixture(t: TestContext) {
    resetRateLimits();
    resetCaptchas();
    const directory = await mkdtemp(path.join(tmpdir(), "canvas-rate-limit-"));
    const db = SqliteStorage.openDatabase(directory);
    const users = createUserRepository(db);
    const user = users.create({ username: "alice", passwordHash: await hashPasswordAsync("password123"), mustChangePassword: false })!;
    const storage = SqliteStorage.open({ db, dataDirectory: directory, ownerId: user.id });
    const previous = process.env.REGISTER_ENABLED;
    process.env.REGISTER_ENABLED = "1";
    const app = createCanvasHttpApp({ url: "" }, new CanvasSession(), {
        users,
        auth: { secret: "test-secret" },
        database: db,
        creditsFor: (id) => createCreditService(db, id),
        contextFor: async () => ({ storage, plugins: {} as PluginManager, tasks: {} as ModelTasks }),
        sessionFor: () => new CanvasSession(),
    });
    const server: Server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    const post = (pathname: string, body: unknown, headers: Record<string, string> = {}) => fetch(base + pathname, {
        method: "POST",
        headers: { "content-type": "application/json", ...headers },
        body: JSON.stringify(body),
    });
    t.after(async () => {
        if (previous === undefined) delete process.env.REGISTER_ENABLED;
        else process.env.REGISTER_ENABLED = previous;
        server.closeAllConnections();
        await new Promise<void>((resolve) => server.close(() => resolve()));
        await storage.close();
        db.close();
        await rm(directory, { recursive: true, force: true });
    });
    return { post, users };
}

test("同一用户名连续失败 5 次后登录被锁，返回 429", async (t) => {
    const { post } = await fixture(t);
    for (let i = 0; i < 3; i += 1) {
        const wrong = await post("/api/auth/login", { username: "alice", password: "wrong-password" });
        assert.equal(wrong.status, 401);
    }
    // 第 3 次失败后要求滑块：不带滑块返回 CAPTCHA_REQUIRED，不增加失败次数。
    const needCaptcha = await post("/api/auth/login", { username: "alice", password: "wrong-password" });
    assert.equal(needCaptcha.status, 401);
    assert.equal(((await needCaptcha.json()) as { error: { code: string } }).error.code, "CAPTCHA_REQUIRED");
    for (let i = 0; i < 2; i += 1) {
        const wrong = await post("/api/auth/login", { username: "alice", password: "wrong-password", ...(await captchaProof()) });
        assert.equal(wrong.status, 401);
    }
    const blocked = await post("/api/auth/login", { username: "alice", password: "password123" });
    assert.equal(blocked.status, 429);
    assert.equal(((await blocked.json()) as { error: { code: string } }).error.code, "TOO_MANY_ATTEMPTS");
});

test("登录成功会清空失败计数，不会误锁", async (t) => {
    const { post } = await fixture(t);
    for (let i = 0; i < 3; i += 1) assert.equal((await post("/api/auth/login", { username: "alice", password: "wrong-password" })).status, 401);
    // 失败 3 次后带滑块 + 正确密码可以登录成功并清零。
    assert.equal((await post("/api/auth/login", { username: "alice", password: "password123", ...(await captchaProof()) })).status, 200);
    for (let i = 0; i < 2; i += 1) assert.equal((await post("/api/auth/login", { username: "alice", password: "wrong-password" })).status, 401);
    assert.equal((await post("/api/auth/login", { username: "alice", password: "password123" })).status, 200);
});

test("同一 IP 注册超过 5 次后返回 429", async (t) => {
    const { post } = await fixture(t);
    const headers = { "cf-connecting-ip": "203.0.113.9" };
    for (let i = 0; i < 5; i += 1) {
        const created = await post("/api/auth/register", { username: `newuser${i}`, password: "password123", ...(await captchaProof()) }, headers);
        assert.equal(created.status, 200);
    }
    const limited = await post("/api/auth/register", { username: "newuser9", password: "password123", ...(await captchaProof()) }, headers);
    assert.equal(limited.status, 429);
    assert.equal(((await limited.json()) as { error: { code: string } }).error.code, "TOO_MANY_ATTEMPTS");
    // 换一个 IP 仍然可以注册，说明是按 IP 桶而不是直接锁死所有人。
    const other = await post("/api/auth/register", { username: "newuser9", password: "password123", ...(await captchaProof()) }, { "cf-connecting-ip": "203.0.113.10" });
    assert.equal(other.status, 200);
});
