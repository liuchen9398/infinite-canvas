import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import express, { type Express, type Request, type Response } from "express";
import type { DatabaseSync } from "node:sqlite";
import type { StoredUser } from "./users.js";
import { writeAudit } from "./audit.js";

/**
 * 站点品牌（平台名称 / Logo / Favicon）。
 * 名称和版本号存 app_settings.site_branding，图片文件放在 dataDirectory/branding/<kind>。
 * GET /api/site 与 /api/site/logo、/api/site/favicon 公开；写接口仅管理员。
 */

const SETTINGS_KEY = "site_branding";
export const DEFAULT_SITE_NAME = "无限画布";

const ALLOWED_MIME = new Set(["image/svg+xml", "image/png", "image/jpeg", "image/webp", "image/x-icon", "image/vnd.microsoft.icon"]);
const LIMITS = { logo: 512 * 1024, favicon: 256 * 1024 } as const;

type Branding = {
    name: string;
    logoMime: string | null;
    logoVersion: number;
    faviconMime: string | null;
    faviconVersion: number;
};

type BrandingImage = { mime: string; data: Buffer };

function readBranding(db: DatabaseSync): Branding {
    const row = db.prepare("select value from app_settings where key = ?").get(SETTINGS_KEY) as { value: string } | undefined;
    if (row) {
        try {
            const parsed = JSON.parse(row.value) as Partial<Branding>;
            return {
                name: typeof parsed.name === "string" && parsed.name.trim() ? parsed.name : DEFAULT_SITE_NAME,
                logoMime: typeof parsed.logoMime === "string" ? parsed.logoMime : null,
                logoVersion: typeof parsed.logoVersion === "number" ? parsed.logoVersion : 0,
                faviconMime: typeof parsed.faviconMime === "string" ? parsed.faviconMime : null,
                faviconVersion: typeof parsed.faviconVersion === "number" ? parsed.faviconVersion : 0,
            };
        } catch {
            // 存的数据损坏时退回默认值。
        }
    }
    return { name: DEFAULT_SITE_NAME, logoMime: null, logoVersion: 0, faviconMime: null, faviconVersion: 0 };
}

function writeBranding(db: DatabaseSync, branding: Branding) {
    db.prepare(`
        insert into app_settings (key, value, updated_at) values (?, ?, ?)
        on conflict (key) do update set value = excluded.value, updated_at = excluded.updated_at
    `).run(SETTINGS_KEY, JSON.stringify(branding), new Date().toISOString());
}

function siteView(branding: Branding) {
    return {
        name: branding.name,
        logoUrl: branding.logoMime ? `/api/site/logo?v=${branding.logoVersion}` : null,
        faviconUrl: branding.faviconMime ? `/api/site/favicon?v=${branding.faviconVersion}` : null,
    };
}

/** 解析 data:image/...;base64,... 字符串。 */
function parseDataUrl(value: string): BrandingImage | "invalid-mime" | "invalid-data" {
    const match = /^data:([a-z0-9.+/-]+);base64,([a-z0-9+/=\s]+)$/i.exec(value.trim());
    if (!match) return "invalid-data";
    const mime = match[1].toLowerCase();
    if (!ALLOWED_MIME.has(mime)) return "invalid-mime";
    const data = Buffer.from(match[2].replace(/\s+/g, ""), "base64");
    if (data.length === 0) return "invalid-data";
    return { mime, data };
}

export function mountSite(app: Express, options: { db: DatabaseSync; dataDirectory: string; actorOf: (req: Request) => StoredUser | undefined }) {
    const brandingDir = path.join(options.dataDirectory, "branding");
    const fileOf = (kind: "logo" | "favicon") => path.join(brandingDir, kind);

    app.get("/api/site", (_req: Request, res: Response) => {
        res.json({ ok: true, ...siteView(readBranding(options.db)) });
    });

    const serveImage = (kind: "logo" | "favicon", mimeKey: "logoMime" | "faviconMime") => async (_req: Request, res: Response) => {
        const branding = readBranding(options.db);
        const mime = branding[mimeKey];
        if (!mime) return void res.status(404).end();
        try {
            const data = await readFile(fileOf(kind));
            res.setHeader("Content-Type", mime);
            // URL 带版本号，文件变化时 URL 跟着变，所以可以长缓存。
            res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
            res.send(data);
        } catch {
            res.status(404).end();
        }
    };
    app.get("/api/site/logo", serveImage("logo", "logoMime"));
    app.get("/api/site/favicon", serveImage("favicon", "faviconMime"));

    app.put("/api/admin/site/branding", express.json({ limit: "1mb" }), async (req: Request, res: Response) => {
        const actor = options.actorOf(req);
        if (actor?.role !== "admin") return void res.status(403).json({ ok: false, error: { code: "FORBIDDEN", message: "只有管理员可以修改站点品牌。" } });
        const next: Branding = { ...readBranding(options.db) };

        const nameRaw = req.body?.name;
        if (nameRaw !== undefined) {
            if (nameRaw === null || (typeof nameRaw === "string" && nameRaw.trim() === "")) {
                next.name = DEFAULT_SITE_NAME;
            } else if (typeof nameRaw === "string") {
                const name = nameRaw.trim();
                if (name.length > 30) return void res.status(400).json({ ok: false, error: { code: "INVALID_NAME", message: "平台名称不能超过 30 个字。" } });
                next.name = name;
            } else {
                return void res.status(400).json({ ok: false, error: { code: "INVALID_NAME", message: "平台名称格式不正确。" } });
            }
        }

        for (const kind of ["logo", "favicon"] as const) {
            const value = req.body?.[kind];
            if (value === undefined) continue;
            const clear = () => {
                if (kind === "logo") { next.logoMime = null; next.logoVersion += 1; }
                else { next.faviconMime = null; next.faviconVersion += 1; }
            };
            if (value === null) {
                clear();
                continue;
            }
            if (typeof value !== "string") return void res.status(400).json({ ok: false, error: { code: "INVALID_IMAGE", message: "图片格式不正确。" } });
            const parsed = parseDataUrl(value);
            if (parsed === "invalid-mime") return void res.status(400).json({ ok: false, error: { code: "INVALID_IMAGE", message: "仅支持 SVG、PNG、JPG、WebP、ICO 图片。" } });
            if (parsed === "invalid-data") return void res.status(400).json({ ok: false, error: { code: "INVALID_IMAGE", message: "图片数据无效。" } });
            if (parsed.data.length > LIMITS[kind]) {
                return void res.status(400).json({ ok: false, error: { code: "IMAGE_TOO_LARGE", message: kind === "logo" ? "Logo 不能超过 512KB。" : "Favicon 不能超过 256KB。" } });
            }
            try {
                await mkdir(brandingDir, { recursive: true });
                await writeFile(fileOf(kind), parsed.data);
            } catch {
                return void res.status(500).json({ ok: false, error: { code: "SAVE_FAILED", message: "图片保存失败，请重试。" } });
            }
            if (kind === "logo") { next.logoMime = parsed.mime; next.logoVersion += 1; }
            else { next.faviconMime = parsed.mime; next.faviconVersion += 1; }
        }

        writeBranding(options.db, next);
        writeAudit(options.db, actor.id, "site.branding", null, { name: next.name, hasLogo: Boolean(next.logoMime), hasFavicon: Boolean(next.faviconMime) });
        res.json({ ok: true, ...siteView(next) });
    });
}
