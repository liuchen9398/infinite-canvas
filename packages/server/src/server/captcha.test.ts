import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { once } from "node:events";
import type { Server } from "node:http";

import { createChallenge, solveChallenge } from "altcha-lib/v1";
import { createCaptcha, resetCaptchas, verifyCaptcha } from "./captcha.js";
import { resetRateLimits } from "./rate-limit.js";
import { createCanvasHttpApp } from "./http.js";
import { CanvasSession } from "../canvas/session.js";
import { SqliteStorage } from "../storage/sqlite-storage.js";
import { createUserRepository } from "./users.js";
import { hashPasswordAsync } from "./auth.js";
import { createCreditService } from "../credits/credits.js";
import type { ModelTasks } from "../models/tasks.js";
import type { PluginManager } from "../plugins/manager.js";

const TEST_SECRET = "test-secret:captcha";

async function solveChallengePayload(secret = TEST_SECRET): Promise<string> {
    const challenge = await createChallenge({ algorithm: "SHA-256", hmacKey: secret, maxNumber: 20_000 });
    const { promise } = solveChallenge(challenge.challenge, challenge.salt, challenge.algorithm, challenge.maxnumber);
    const solution = await promise;
    if (!solution) throw new Error("challenge not solved");
    return Buffer.from(JSON.stringify({
        algorithm: challenge.algorithm,
        challenge: challenge.challenge,
        number: solution.number,
        salt: challenge.salt,
        signature: challenge.signature,
    })).toString("base64");
}

test("ALTCHA 挑战在服务端可校验，同一 payload 不能重放", async () => {
    resetCaptchas();
    const challenge = await createCaptcha(TEST_SECRET);
    assert.equal(challenge.algorithm, "SHA-256");
    const { promise } = solveChallenge(challenge.challenge, challenge.salt, challenge.algorithm, challenge.maxnumber);
    const solution = await promise;
    assert.ok(solution);
    const payload = Buffer.from(JSON.stringify({
        algorithm: challenge.algorithm,
        challenge: challenge.challenge,
        number: solution!.number,
        salt: challenge.salt,
        signature: challenge.signature,
    })).toString("base64");
    assert.equal(await verifyCaptcha(payload, TEST_SECRET), true);
    assert.equal(await verifyCaptcha(payload, TEST_SECRET), false, "同一 payload 通过后立即作废");
    assert.equal(await verifyCaptcha("not-a-payload", TEST_SECRET), false);
    assert.equal(await verifyCaptcha("", TEST_SECRET), false);
    assert.equal(await verifyCaptcha(null, TEST_SECRET), false);
});

test("用错误密钥签发的挑战不能通过校验", async () => {
    resetCaptchas();
    const payload = await solveChallengePayload("another-secret");
    assert.equal(await verifyCaptcha(payload, TEST_SECRET), false);
});

async function fixture(t: TestContext) {
    resetRateLimits();
    resetCaptchas();
    const directory = await mkdtemp(path.join(tmpdir(), "canvas-captcha-"));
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
    const get = (pathname: string, headers: Record<string, string> = {}) => fetch(base + pathname, { headers });
    t.after(async () => {
        if (previous === undefined) delete process.env.REGISTER_ENABLED;
        else process.env.REGISTER_ENABLED = previous;
        server.closeAllConnections();
        await new Promise<void>((resolve) => server.close(() => resolve()));
        await storage.close();
        db.close();
        await rm(directory, { recursive: true, force: true });
    });
    return { post, get };
}

test("验证码挑战接口返回挑战参数，注册必须带正确 payload", async (t) => {
    const { post, get } = await fixture(t);
    const challengeRes = await get("/api/auth/captcha");
    assert.equal(challengeRes.status, 200);
    const challenge = await challengeRes.json() as { algorithm: string; challenge: string; salt: string; signature: string };
    assert.equal(challenge.algorithm, "SHA-256");
    assert.ok(challenge.challenge && challenge.salt && challenge.signature);

    const missing = await post("/api/auth/register", { username: "user1", password: "password123" });
    assert.equal(missing.status, 400);
    assert.equal(((await missing.json()) as { error: { code: string } }).error.code, "CAPTCHA_REQUIRED");

    const wrong = await post("/api/auth/register", { username: "user1", password: "password123", captchaPayload: "garbage" });
    assert.equal(wrong.status, 400);
    assert.equal(((await wrong.json()) as { error: { code: string } }).error.code, "CAPTCHA_INVALID");

    const payload = await solveChallengePayload();
    const created = await post("/api/auth/register", { username: "user1", password: "password123", captchaPayload: payload });
    assert.equal(created.status, 200);
});

test("每次登录都必须带验证 payload，首次请求也不例外", async (t) => {
    const { post } = await fixture(t);
    const noCaptcha = await post("/api/auth/login", { username: "alice", password: "password123" });
    assert.equal(noCaptcha.status, 401);
    const noBody = await noCaptcha.json() as { error: { code: string }; captchaRequired: boolean };
    assert.equal(noBody.error.code, "CAPTCHA_REQUIRED");
    assert.equal(noBody.captchaRequired, true);

    const invalid = await post("/api/auth/login", { username: "alice", password: "password123", captchaPayload: "garbage" });
    assert.equal(invalid.status, 401);
    assert.equal(((await invalid.json()) as { error: { code: string } }).error.code, "CAPTCHA_INVALID");

    const wrong = await post("/api/auth/login", { username: "alice", password: "bad-password", captchaPayload: await solveChallengePayload() });
    assert.equal(wrong.status, 401);
    const wrongBody = await wrong.json() as { error: { code: string }; captchaRequired: boolean };
    assert.equal(wrongBody.error.code, "INVALID_CREDENTIALS");
    assert.equal(wrongBody.captchaRequired, true);

    const ok = await post("/api/auth/login", { username: "alice", password: "password123", captchaPayload: await solveChallengePayload() });
    assert.equal(ok.status, 200);
});
