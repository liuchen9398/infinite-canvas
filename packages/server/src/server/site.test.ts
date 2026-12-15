import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { once } from "node:events";
import express from "express";
import type { Server } from "node:http";

import { SqliteStorage } from "../storage/sqlite-storage.js";
import { createUserRepository } from "./users.js";
import { mountSite } from "./site.js";

async function fixture(t: TestContext) {
    const directory = await mkdtemp(path.join(tmpdir(), "canvas-site-"));
    const db = SqliteStorage.openDatabase(directory);
    const users = createUserRepository(db);
    const boss = users.create({ username: "boss", passwordHash: "scrypt$salt$hash", role: "admin" })!;
    const member = users.create({ username: "member", passwordHash: "scrypt$salt$hash" })!;
    const actor = { current: boss as typeof boss | typeof member };
    const app = express();
    mountSite(app, { db, dataDirectory: directory, actorOf: () => actor.current });
    const server: Server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    t.after(async () => {
        server.closeAllConnections();
        await new Promise<void>((resolve) => server.close(() => resolve()));
        db.close();
        await rm(directory, { recursive: true, force: true });
    });
    const json = async (method: string, pathname: string, body?: unknown) => {
        const response = await fetch(base + pathname, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
        return { status: response.status, body: await response.json().catch(() => null) as Record<string, unknown> | null };
    };
    const raw = (pathname: string) => fetch(base + pathname);
    return { json, raw, actor, boss, member, db };
}

const SVG = `data:image/svg+xml;base64,${Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>").toString("base64")}`;

test("默认站点品牌：名称为无限画布，没有自定义 logo/favicon", async (t) => {
    const { json } = await fixture(t);
    const res = await json("GET", "/api/site");
    assert.equal(res.status, 200);
    assert.equal(res.body?.name, "无限画布");
    assert.equal(res.body?.logoUrl, null);
    assert.equal(res.body?.faviconUrl, null);
    assert.equal((await (await fixture(t)).raw("/api/site/logo")).status, 404);
});

test("管理员可以改名称、上传/清除 logo 与 favicon", async (t) => {
    const { json, raw } = await fixture(t);
    const updated = await json("PUT", "/api/admin/site/branding", { name: " 我的画布 ", logo: SVG, favicon: SVG });
    assert.equal(updated.status, 200);
    assert.equal(updated.body?.name, "我的画布");
    assert.equal(updated.body?.logoUrl, "/api/site/logo?v=1");
    assert.equal(updated.body?.faviconUrl, "/api/site/favicon?v=1");

    const logo = await raw("/api/site/logo?v=1");
    assert.equal(logo.status, 200);
    assert.equal(logo.headers.get("content-type"), "image/svg+xml");
    assert.match(await logo.text(), /<svg/);

    const site = await json("GET", "/api/site");
    assert.equal(site.body?.name, "我的画布");

    // name 用空串恢复默认；清除 logo
    const cleared = await json("PUT", "/api/admin/site/branding", { name: "", logo: null });
    assert.equal(cleared.status, 200);
    assert.equal(cleared.body?.name, "无限画布");
    assert.equal(cleared.body?.logoUrl, null);
    assert.equal(cleared.body?.faviconUrl, "/api/site/favicon?v=1");
    assert.equal((await raw("/api/site/logo")).status, 404);
});

test("普通用户改不了站点品牌，非法输入被拒", async (t) => {
    const { json, actor, member } = await fixture(t);
    actor.current = member;
    assert.equal((await json("PUT", "/api/admin/site/branding", { name: "x" })).status, 403);
    actor.current = undefined as unknown as typeof member;
    assert.equal((await json("PUT", "/api/admin/site/branding", { name: "x" })).status, 403);
});

test("站点品牌校验：名字过长、非法图片类型、超大文件都返回 400", async (t) => {
    const { json, boss } = await fixture(t);
    const long = await json("PUT", "/api/admin/site/branding", { name: "x".repeat(31) });
    assert.equal(long.status, 400);
    assert.equal((long.body?.error as { code?: string })?.code, "INVALID_NAME");

    const badMime = await json("PUT", "/api/admin/site/branding", { logo: "data:text/html;base64,PGh0bWw+" });
    assert.equal(badMime.status, 400);
    assert.equal((badMime.body?.error as { code?: string })?.code, "INVALID_IMAGE");

    const huge = `data:image/png;base64,${Buffer.alloc(300 * 1024, 1).toString("base64")}`;
    const tooLarge = await json("PUT", "/api/admin/site/branding", { favicon: huge });
    assert.equal(tooLarge.status, 400);
    assert.equal((tooLarge.body?.error as { code?: string })?.code, "IMAGE_TOO_LARGE");

    const audit = (await json("PUT", "/api/admin/site/branding", { name: "新名字" })).status;
    assert.equal(audit, 200);
    assert.ok(boss);
});
