import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import type { Express, Request, Response } from "express";
import { BUILTIN_PROMPT_SOURCES, type BuiltinPromptSourceDef } from "@infinite-canvas/shared/prompt-sources";
import { consumeWindow } from "./rate-limit.js";

/**
 * 内置提示词库检索：随应用发布的几个大数据源（合计原始 ~19MB、gzip ~6.8MB）不再让每个浏览器
 * 下载整份 JSON，而是由服务端加载到内存、按条件过滤后只下发当前页的几十条。
 */

type PromptItem = {
    id: string;
    title: string;
    prompt: string;
    description: string;
    coverUrl: string;
    referenceImageUrls: string[];
    tags: string[];
    preview: string;
    createdAt: string;
    updatedAt: string;
    author?: string;
    sourceUrl?: string;
    imageMode?: string;
    imageModel?: string;
    imageSize?: string;
    imageCount?: number;
    sourceId: string;
    category: string;
    githubUrl: string;
};

const LOCAL_SOURCES = BUILTIN_PROMPT_SOURCES.filter((source) => source.url.startsWith("/prompt-sources/"));
const RATE_LIMIT_PER_MINUTE = 1200;
const PAGE_MAX = 100;
const REFRESH_AFTER_MS = 10 * 60_000;

const cache = new Map<string, { mtimeMs: number; loadedAt: number; items: PromptItem[] }>();

async function loadSource(directory: string, source: BuiltinPromptSourceDef): Promise<PromptItem[]> {
    const file = path.join(directory, `${source.id}.json`);
    const info = await stat(file);
    const cached = cache.get(source.id);
    if (cached && cached.mtimeMs === info.mtimeMs && Date.now() - cached.loadedAt < REFRESH_AFTER_MS) return cached.items;
    const data: unknown = JSON.parse(await readFile(file, "utf8"));
    if (!Array.isArray(data)) throw new Error(`提示词源格式错误：${source.id}`);
    const items = normalizeItems(data, source);
    cache.set(source.id, { mtimeMs: info.mtimeMs, loadedAt: Date.now(), items });
    return items;
}

function normalizeItems(values: unknown[], source: BuiltinPromptSourceDef): PromptItem[] {
    const seen = new Set<string>();
    const items: PromptItem[] = [];
    values.forEach((value, index) => {
        const record = asRecord(value);
        const title = stringValue(record.title).trim();
        const prompt = stringValue(record.prompt).trim();
        if (!title || !prompt) return;
        const id = stringValue(record.id).trim() || `${source.id}-${leftPad(index + 1)}`;
        if (seen.has(id)) return;
        seen.add(id);
        const referenceImageUrls = stringArray(record.referenceImageUrls).map((url) => absoluteUrl(source.url, url));
        const coverUrl = absoluteUrl(source.url, stringValue(record.coverUrl)) || referenceImageUrls[0] || "";
        const sourceUrl = absoluteUrl(source.url, stringValue(record.sourceUrl));
        items.push({
            id,
            title,
            prompt,
            description: stringValue(record.description),
            coverUrl,
            referenceImageUrls,
            tags: stringArray(record.tags),
            preview: stringValue(record.preview),
            createdAt: stringValue(record.createdAt),
            updatedAt: stringValue(record.updatedAt),
            ...(optionalString(record.author) ? { author: optionalString(record.author) } : {}),
            ...(sourceUrl ? { sourceUrl } : {}),
            ...(optionalString(record.imageMode) ? { imageMode: optionalString(record.imageMode) } : {}),
            ...(optionalString(record.imageModel) ? { imageModel: optionalString(record.imageModel) } : {}),
            ...(optionalString(record.imageSize) ? { imageSize: optionalString(record.imageSize) } : {}),
            ...(optionalNumber(record.imageCount) !== undefined ? { imageCount: optionalNumber(record.imageCount) } : {}),
            sourceId: source.id,
            category: source.name,
            githubUrl: sourceUrl || source.homepage,
        });
    });
    return items;
}

function asRecord(value: unknown): Record<string, unknown> {
    return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
}

function stringValue(value: unknown) {
    return typeof value === "string" || typeof value === "number" ? String(value) : "";
}

function stringArray(value: unknown) {
    return Array.isArray(value) ? value.map(stringValue).map((item) => item.trim()).filter(Boolean) : [];
}

function optionalString(value: unknown) {
    const result = stringValue(value).trim();
    return result || undefined;
}

function optionalNumber(value: unknown) {
    const result = Number(value);
    return Number.isFinite(result) && result > 0 ? result : undefined;
}

function absoluteUrl(baseUrl: string, value: string) {
    if (!value) return "";
    try {
        return new URL(value, baseUrl).toString();
    } catch {
        return value;
    }
}

function leftPad(value: number) {
    return String(value).padStart(4, "0");
}

function clientIpOf(req: Request) {
    const header = req.headers["cf-connecting-ip"] ?? req.headers["x-forwarded-for"] ?? req.ip;
    const raw = Array.isArray(header) ? header[0] : header;
    return (raw ?? "").split(",")[0].trim() || "unknown";
}

function parseNonNegativeInt(value: unknown, fallback: number) {
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : fallback;
}

function filterPrompts(items: PromptItem[], options: { keyword: string; category: string; tags: string[] }) {
    const wantedTags = options.tags.length ? options.tags.map((tag) => tag.toLowerCase()) : [];
    return items.filter((item) => {
        if (options.category && options.category !== "all" && item.category !== options.category) return false;
        if (wantedTags.length) {
            const itemTags = item.tags.map((tag) => tag.toLowerCase());
            if (!wantedTags.some((tag) => itemTags.includes(tag))) return false;
        }
        if (!options.keyword) return true;
        return [item.title, item.prompt, item.description, item.category, ...item.tags].join(" ").toLowerCase().includes(options.keyword);
    });
}

export function mountPromptLibrary(app: Express, directory?: string) {
    if (!directory) return;
    app.get("/api/public/prompts", async (req: Request, res: Response) => {
        if (consumeWindow(`prompts:ip:${clientIpOf(req)}`, RATE_LIMIT_PER_MINUTE, 60_000).locked) {
            return void res.status(429).json({ error: { code: "TOO_MANY_ATTEMPTS", message: "请求过于频繁，请稍后再试。" } });
        }
        const requestedIds = typeof req.query.sources === "string" && req.query.sources.trim()
            ? req.query.sources.split(",").map((id) => id.trim()).filter(Boolean)
            : LOCAL_SOURCES.map((source) => source.id);
        const byId = new Map(LOCAL_SOURCES.map((source) => [source.id, source]));
        const seen = new Set<string>();
        const sources: BuiltinPromptSourceDef[] = [];
        for (const id of requestedIds) {
            const source = byId.get(id);
            if (source && !seen.has(id)) { seen.add(id); sources.push(source); }
        }
        const keyword = typeof req.query.keyword === "string" ? req.query.keyword.trim().toLowerCase() : "";
        const category = typeof req.query.category === "string" ? req.query.category : "all";
        const rawTags = req.query.tag;
        const tags = (Array.isArray(rawTags) ? rawTags : [rawTags]).filter((tag): tag is string => typeof tag === "string").map((tag) => tag.trim()).filter(Boolean);
        const offset = parseNonNegativeInt(req.query.offset, 0);
        const limit = Math.min(PAGE_MAX, parseNonNegativeInt(req.query.limit, 20));

        let items: PromptItem[] = [];
        for (const source of sources) {
            try {
                items = items.concat(await loadSource(directory, source));
            } catch (error) {
                console.error("[prompts] load local source failed", { source: source.id, error: error instanceof Error ? error.message : String(error) });
            }
        }
        const withoutTag = filterPrompts(items, { keyword, category, tags: [] });
        const filtered = filterPrompts(items, { keyword, category, tags });
        const matchTags = Array.from(new Set(withoutTag.flatMap((item) => item.tags).filter(Boolean)));
        res.json({
            items: limit > 0 ? filtered.slice(offset, offset + limit) : [],
            tags: matchTags,
            categories: sources.map((source) => source.name),
            total: filtered.length,
        });
    });
}
