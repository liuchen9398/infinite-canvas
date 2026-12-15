import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, rename, stat, unlink, writeFile } from "node:fs/promises";
import { isIPv4, isIPv6 } from "node:net";
import { lookup } from "node:dns/promises";
import os from "node:os";
import path from "node:path";
import type { Express } from "express";
import axios from "axios";

import { consumeWindow } from "./rate-limit.js";

/**
 * 素材封面图代理：上游图床（X/Twitter、GitHub raw 等）在部分网络下直连会被掐断，
 * 这里用服务端网络（容器已配置 HTTP(S)_PROXY）转发并落一份临时缓存。
 */
const MAX_BYTES = 8 * 1024 * 1024;
const MAX_REDIRECTS = 3;
const REQUEST_TIMEOUT_MS = 20_000;
const CACHE_MAX_AGE_SECONDS = 7 * 24 * 60 * 60;
const CACHE_SOFT_LIMIT = 200 * 1024 * 1024;
const CACHE_HARD_LIMIT = 256 * 1024 * 1024;
const CACHE_TRIM_EVERY = 40;
const RATE_LIMIT_PER_MINUTE = 1200;

const cacheDir = path.join(os.tmpdir(), "infinite-canvas-prompt-images");
const hostChecks = new Map<string, { ok: boolean; expiresAt: number }>();
let cacheWrites = 0;
let trimming: Promise<void> | undefined;

type ImageResult = { buffer: Buffer; contentType: string };

export function mountPromptImages(app: Express) {
    app.get("/api/public/prompt-image", async (req, res) => {
        const raw = req.query.url;
        if (typeof raw !== "string" || !raw || raw.length > 2048 || !URL.canParse(raw)) return void res.status(400).end();
        const ip = String(req.headers["cf-connecting-ip"] ?? req.headers["x-forwarded-for"] ?? req.ip ?? "").split(",")[0].trim() || "unknown";
        if (consumeWindow(`prompt-image:${ip}`, RATE_LIMIT_PER_MINUTE, 60_000).locked) return void res.status(429).end();

        let target: URL;
        try {
            target = new URL(raw);
        } catch {
            return void res.status(400).end();
        }
        if (!["http:", "https:"].includes(target.protocol) || target.username || target.password) return void res.status(400).end();
        if (target.port && target.port !== "80" && target.port !== "443") return void res.status(400).end();

        const key = createHash("sha256").update(target.href).digest("hex");
        const file = path.join(cacheDir, key);
        const metaFile = `${file}.json`;
        const cached = await readCached(file, metaFile);
        if (cached) return void sendImage(req, res, key, cached);

        try {
            const image = await fetchImage(target, 0);
            await writeCached(file, metaFile, key, image);
            sendImage(req, res, key, image);
        } catch (error) {
            console.error("[prompt-image] proxy failed", { url: target.href, error: error instanceof Error ? error.message : String(error) });
            if (!res.headersSent) res.status(502).end();
        }
    });
}

function sendImage(req: import("express").Request, res: import("express").Response, etag: string, image: ImageResult) {
    res.setHeader("Content-Type", image.contentType);
    res.setHeader("Content-Length", String(image.buffer.length));
    res.setHeader("Cache-Control", `public, max-age=${CACHE_MAX_AGE_SECONDS}, immutable`);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("ETag", `"${etag}"`);
    if (req.headers["if-none-match"] === `"${etag}"`) return void res.status(304).end();
    res.status(200).end(image.buffer);
}

async function readCached(file: string, metaFile: string): Promise<ImageResult | null> {
    try {
        const meta = JSON.parse(await readFile(metaFile, "utf8")) as { contentType?: string };
        if (!meta.contentType?.startsWith("image/")) return null;
        return { buffer: await readFile(file), contentType: meta.contentType };
    } catch {
        return null;
    }
}

async function writeCached(file: string, metaFile: string, key: string, image: ImageResult) {
    try {
        await mkdir(cacheDir, { recursive: true });
        const tmp = path.join(cacheDir, `${key}.${process.pid}.${Date.now()}.tmp`);
        await writeFile(tmp, image.buffer);
        await rename(tmp, file);
        await writeFile(metaFile, JSON.stringify({ contentType: image.contentType }), "utf8");
        cacheWrites += 1;
        if (cacheWrites % CACHE_TRIM_EVERY === 0) void trimCache();
    } catch (error) {
        console.error("[prompt-image] cache write failed", error);
    }
}

async function trimCache() {
    if (trimming) return;
    trimming = (async () => {
        try {
            const names = await readdir(cacheDir);
            const files: { path: string; size: number; mtime: number }[] = [];
            let total = 0;
            for (const name of names) {
                if (name.endsWith(".tmp")) continue;
                const full = path.join(cacheDir, name);
                const info = await stat(full).catch(() => null);
                if (!info?.isFile()) continue;
                files.push({ path: full, size: info.size, mtime: info.mtimeMs });
                total += info.size;
            }
            if (total <= CACHE_HARD_LIMIT) return;
            files.sort((a, b) => a.mtime - b.mtime);
            for (const item of files) {
                if (total <= CACHE_SOFT_LIMIT) break;
                await unlink(item.path).catch(() => undefined);
                total -= item.size;
            }
        } finally {
            trimming = undefined;
        }
    })();
    await trimming;
}

async function fetchImage(target: URL, depth: number): Promise<ImageResult> {
    if (depth > MAX_REDIRECTS) throw new Error("redirect limit exceeded");
    await assertPublicTarget(target);
    const response = await axios.request<ArrayBuffer>({
        url: target.href,
        method: "GET",
        responseType: "arraybuffer",
        maxRedirects: 0,
        validateStatus: () => true,
        timeout: REQUEST_TIMEOUT_MS,
        maxContentLength: MAX_BYTES,
        headers: { accept: "image/*", "user-agent": "infinite-canvas-image-proxy" },
    });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
        const location = response.headers.location;
        if (typeof location !== "string" || !location) throw new Error(`redirect without location (${response.status})`);
        return fetchImage(new URL(location, target), depth + 1);
    }
    if (response.status !== 200) throw new Error(`upstream status ${response.status}`);
    const contentType = String(response.headers["content-type"] ?? "").split(";")[0].trim().toLowerCase();
    if (!contentType.startsWith("image/")) throw new Error(`unexpected content type ${contentType || "unknown"}`);
    const length = Number(response.headers["content-length"] ?? 0);
    if (length > MAX_BYTES) throw new Error(`image too large (${length})`);
    const buffer = Buffer.from(response.data);
    if (!buffer.length) throw new Error("empty image");
    if (buffer.length > MAX_BYTES) throw new Error("image too large");
    return { buffer, contentType };
}

async function assertPublicTarget(target: URL) {
    const host = target.hostname.toLowerCase();
    if (!host) throw new Error("missing host");
    const cached = hostChecks.get(host);
    if (cached && cached.expiresAt > Date.now()) {
        if (!cached.ok) throw new Error("private host");
        return;
    }
    const ok = await isPublicHost(host);
    hostChecks.set(host, { ok, expiresAt: Date.now() + 10 * 60_000 });
    if (!ok) throw new Error("private host");
}

async function isPublicHost(host: string) {
    if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) return false;
    if (isIPv4(host) || isIPv6(host)) return isPublicAddress(host);
    try {
        const records = await lookup(host, { all: true, verbatim: true });
        return records.length > 0 && records.every((record) => isPublicAddress(record.address));
    } catch {
        return false;
    }
}

function isPublicAddress(address: string) {
    if (isIPv4(address)) {
        const [a, b] = address.split(".").map(Number);
        if (a === 0 || a === 10 || a === 127 || a >= 224) return false;
        if (a === 100 && b >= 64 && b <= 127) return false;
        if (a === 169 && b === 254) return false;
        if (a === 172 && b >= 16 && b <= 31) return false;
        if (a === 192 && b === 168) return false;
        if (a === 198 && (b === 18 || b === 19)) return false;
        return true;
    }
    if (isIPv6(address)) {
        const value = address.toLowerCase();
        if (value === "::" || value === "::1") return false;
        if (value.startsWith("::ffff:")) return isPublicAddress(value.slice(7));
        if (/^f[cd][0-9a-f]{2}:/.test(value)) return false;
        if (/^fe[89ab][0-9a-f]:/.test(value)) return false;
        if (value.startsWith("ff")) return false;
        if (value.startsWith("2001:db8:")) return false;
        return true;
    }
    return false;
}

/** 测试/诊断用：确认缓存文件是否存在。 */
export function promptImageCacheDir() {
    return cacheDir;
}

export function promptImageCacheExists(url: string) {
    const key = createHash("sha256").update(url).digest("hex");
    return existsSync(path.join(cacheDir, key));
}
