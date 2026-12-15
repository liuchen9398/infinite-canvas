import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { once } from "node:events";
import type { Server } from "node:http";

import { createCanvasHttpApp } from "./http.js";
import { CanvasSession } from "../canvas/session.js";
import { SqliteStorage } from "../storage/sqlite-storage.js";
import { createUserRepository } from "./users.js";
import { hashPasswordAsync } from "./auth.js";
import type { ModelTasks } from "../models/tasks.js";
import type { PluginManager } from "../plugins/manager.js";

const PNG_1X1 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=";

async function fixture(t: TestContext) {
    const directory = await mkdtemp(path.join(tmpdir(), "canvas-profile-"));
    const db = SqliteStorage.openDatabase(directory);
    const users = createUserRepository(db);
    const user = users.create({ username: "tester", passwordHash: await hashPasswordAsync("password123"), mustChangePassword: false })!;
    users.create({ username: "occupied", passwordHash: await hashPasswordAsync("password123"), mustChangePassword: false });
    const storage = SqliteStorage.open({ db, dataDirectory: directory, ownerId: user.id });
    const app = createCanvasHttpApp({ url: "" }, new CanvasSession(), {
        users,
        auth: { secret: "test-secret" },
        database: db,
        dataDirectory: directory,
        contextFor: async () => ({ storage, plugins: {} as PluginManager, tasks: {} as ModelTasks }),
        sessionFor: () => new CanvasSession(),
    });
    const server: Server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;

    const login = async (username: string, password: string) => {
        const response = await fetch(`${base}/api/auth/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username, password }) });
        return { status: response.status, cookie: response.headers.get("set-cookie")?.split(";")[0] ?? "" };
    };
    const profile = (cookie: string, body: unknown) => fetch(`${base}/api/auth/profile`, { method: "PUT", headers: { "content-type": "application/json", cookie }, body: JSON.stringify(body) });
    const session = await login("tester", "password123");

    t.after(async () => {
        server.closeAllConnections();
        await new Promise<void>((resolve) => server.close(() => resolve()));
        await storage.close();
        db.close();
        await rm(directory, { recursive: true, force: true });
    });
    return { base, cookie: session.cookie, profile, login, users, user, db };
}

test("修改资料：用户名校验、重名拒绝，成功后可用新用户名登录且当前会话保留", async (t) => {
    const { base, cookie, profile, login, user } = await fixture(t);
    assert.equal((await fetch(`${base}/api/auth/profile`, { method: "PUT", headers: { "content-type": "application/json" }, body: "{}" })).status, 401);

    assert.equal((await profile(cookie, { username: "x" })).status, 400);
    assert.equal((await profile(cookie, { username: "occupied" })).status, 409);

    const changed = await profile(cookie, { username: "renamed_1" });
    assert.equal(changed.status, 200);
    const body = (await changed.json()) as { user: { id: string; username: string; avatarUrl: string | null } };
    assert.equal(body.user.id, user.id);
    assert.equal(body.user.username, "renamed_1");
    assert.equal(body.user.avatarUrl, null);

    const me = await fetch(`${base}/api/auth/me`, { headers: { cookie } });
    assert.equal(me.status, 200);
    assert.equal(((await me.json()) as { user: { username: string } }).user.username, "renamed_1");
    assert.equal((await login("tester", "password123")).status, 401);
    assert.equal((await login("renamed_1", "password123")).status, 200);
});

test("修改资料：头像上传、版本号更新、公开读取与清除", async (t) => {
    const { base, cookie, profile, users, user } = await fixture(t);
    const image = `data:image/png;base64,${PNG_1X1}`;

    const uploaded = await profile(cookie, { avatar: image });
    assert.equal(uploaded.status, 200);
    const first = (await uploaded.json()) as { user: { avatarUrl: string | null } };
    assert.ok(first.user.avatarUrl?.startsWith(`/api/public/avatar/${user.id}?v=1`));

    const served = await fetch(`${base}${first.user.avatarUrl}`);
    assert.equal(served.status, 200);
    assert.equal(served.headers.get("content-type"), "image/png");
    assert.match(served.headers.get("cache-control") ?? "", /immutable/);
    assert.deepEqual(Buffer.from(await served.arrayBuffer()), Buffer.from(PNG_1X1, "base64"));

    const second = await profile(cookie, { avatar: image });
    const secondBody = (await second.json()) as { user: { avatarUrl: string | null } };
    assert.ok(secondBody.user.avatarUrl?.includes("?v=2"));
    assert.equal(users.findById(user.id)?.avatarMime, "image/png");

    assert.equal((await profile(cookie, { avatar: "data:image/svg+xml;base64,AAAA" })).status, 400);
    const tooLarge = `data:image/png;base64,${Buffer.alloc(1024 * 1024 + 10).toString("base64")}`;
    assert.equal((await profile(cookie, { avatar: tooLarge })).status, 400);

    const cleared = await profile(cookie, { avatar: null });
    assert.equal(cleared.status, 200);
    assert.equal(((await cleared.json()) as { user: { avatarUrl: string | null } }).user.avatarUrl, null);
    assert.equal((await fetch(`${base}${first.user.avatarUrl}`)).status, 404);
});
