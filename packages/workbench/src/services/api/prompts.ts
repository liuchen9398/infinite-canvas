import { appDatabase } from "@workbench/utils/indexed-db";
import localforage from "localforage";

import { runPromptSource, type RawPrompt } from "./prompt-source-runtime";
import { usePromptSourceStore } from "@workbench/stores/use-prompt-source-store";

import type { PromptSource } from "./prompt-source-presets";

export type Prompt = RawPrompt & {
    sourceId: string;
    category: string;
    githubUrl: string;
};

export const ALL_PROMPTS_OPTION = "all";

export type PromptListResponse = {
    items: Prompt[];
    tags: string[];
    categories: string[];
    total: number;
};

export type PromptSourceStatus = {
    sourceId: string;
    count: number;
    lastSuccessAt: string;
    lastError: string;
};

export type PromptSourceRefreshResult = PromptSourceStatus & {
    sourceName: string;
    success: boolean;
};

export type PromptSourceRefreshSummary = {
    results: PromptSourceRefreshResult[];
    total: number;
    successCount: number;
    failureCount: number;
};

type SourceCache = PromptSourceStatus & {
    items: Prompt[];
    fetchedAt: number;
    signature: string;
};

const cacheTtlMs = 1000 * 60 * 60;
const refreshFailure = "提示词来源更新失败，请检查来源地址后重试。";
const promptCacheStore = localforage.createInstance({ name: appDatabase, storeName: "prompt_cache" });
const loadingSources = new Map<PromptSource, Promise<PromptSourceRefreshResult | null>>();
// 首次进入需要拉取全部内置源（含上万条的大源），限制并发数量在提速和避免占满带宽之间取平衡。
const MAX_CONCURRENT_REFRESHES = 3;
let activeRefreshes = 0;
const refreshWaiters: (() => void)[] = [];

async function withRefreshSlot<T>(task: () => Promise<T>): Promise<T> {
    if (activeRefreshes >= MAX_CONCURRENT_REFRESHES) await new Promise<void>((resolve) => refreshWaiters.push(resolve));
    activeRefreshes++;
    try {
        return await task();
    } finally {
        activeRefreshes--;
        refreshWaiters.shift()?.();
    }
}

function enabledSources() {
    return usePromptSourceStore.getState().sources.filter((source) => source.enabled);
}

function cacheKey(sourceId: string) {
    return `prompt-source:${sourceId}`;
}

function sourceSignature(source: PromptSource) {
    return JSON.stringify([source.name, source.url, source.homepage]);
}

function withSourceMeta(source: PromptSource, items: RawPrompt[]): Prompt[] {
    return items.map((item) => ({
        ...item,
        description: item.description || "",
        referenceImageUrls: Array.isArray(item.referenceImageUrls) ? item.referenceImageUrls : [],
        sourceId: source.id,
        category: source.name,
        githubUrl: item.sourceUrl || source.homepage,
    }));
}

async function readSourceCache(source: PromptSource) {
    const cache = await promptCacheStore.getItem<SourceCache>(cacheKey(source.id));
    return cache?.signature === sourceSignature(source) ? cache : null;
}

async function refreshSourceRecord(source: PromptSource): Promise<PromptSourceRefreshResult | null> {
    if (!usePromptSourceStore.getState().sources.includes(source)) return null;
    const request = new AbortController();
    const unsubscribe = usePromptSourceStore.subscribe(({ sources }) => {
        if (!sources.includes(source)) request.abort();
    });
    try {
        const previous = await readSourceCache(source);
        if (request.signal.aborted) return null;
        let items: Prompt[];
        let fetchedAt: number;
        let lastSuccessAt: string;
        let lastError = "";
        try {
            items = withSourceMeta(source, await runPromptSource(source, { signal: request.signal }));
            fetchedAt = Date.now();
            lastSuccessAt = new Date(fetchedAt).toISOString();
        } catch (error) {
            if (request.signal.aborted) return null;
            console.error("[prompts] refresh source", error);
            items = previous?.items ?? [];
            fetchedAt = previous?.fetchedAt ?? 0;
            lastSuccessAt = previous?.lastSuccessAt ?? "";
            lastError = refreshFailure;
        }
        if (request.signal.aborted) return null;
        const cache: SourceCache = { sourceId: source.id, items, count: items.length, lastSuccessAt, fetchedAt, lastError, signature: sourceSignature(source) };
        await promptCacheStore.setItem(cacheKey(source.id), cache);
        return request.signal.aborted ? null : { sourceId: source.id, sourceName: source.name, count: items.length, lastSuccessAt, lastError, success: !lastError };
    } finally {
        unsubscribe();
    }
}

function getOrStartRefresh(source: PromptSource) {
    const current = loadingSources.get(source);
    if (current) return current;
    // 手动刷新、定时刷新和缓存更新共用限流槽，避免一次性拉太多大文件挤占本地数据通道。
    const loading = withRefreshSlot(() => refreshSourceRecord(source)).finally(() => loadingSources.delete(source));
    loadingSources.set(source, loading);
    return loading;
}

async function getSourcePrompts(source: PromptSource): Promise<Prompt[]> {
    const cached = await readSourceCache(source);
    if (!usePromptSourceStore.getState().sources.includes(source)) return [];
    if (cached) {
        const stale = Date.now() - cached.fetchedAt >= cacheTtlMs;
        if (stale) void getOrStartRefresh(source).catch(() => undefined);
        return withSourceMeta(source, cached.items);
    }
    const result = await getOrStartRefresh(source);
    if (!result) return [];
    if (!result.success) throw new Error(result.lastError);
    const latest = await readSourceCache(source);
    return usePromptSourceStore.getState().sources.includes(source) ? latest?.items ?? [] : [];
}

function isLocalBuiltInSource(source: PromptSource) {
    return source.builtIn && source.url.startsWith("/prompt-sources/");
}

type LocalPromptSegmentResult = { items: Prompt[]; tags: string[]; total: number };

/** 向服务端请求内置本地源的一页结果；服务端负责加载大数据源并过滤，避免浏览器下载整份 JSON。 */
async function fetchLocalPromptSegment(sources: PromptSource[], options: { keyword: string; tags: string[]; category: string; offset: number; limit: number }): Promise<LocalPromptSegmentResult | null> {
    const params = new URLSearchParams();
    params.set("sources", sources.map((source) => source.id).join(","));
    if (options.keyword) params.set("keyword", options.keyword);
    if (isActiveOption(options.category)) params.set("category", options.category);
    for (const tag of options.tags) params.append("tag", tag);
    params.set("offset", String(options.offset));
    params.set("limit", String(options.limit));
    try {
        const response = await fetch(`/api/public/prompts?${params.toString()}`, { headers: { accept: "application/json" } });
        if (!response.ok) return null;
        const data = await response.json() as Partial<LocalPromptSegmentResult>;
        if (!Array.isArray(data.items) || typeof data.total !== "number") return null;
        return { items: data.items, tags: Array.isArray(data.tags) ? data.tags : [], total: data.total };
    } catch {
        return null;
    }
}

export async function fetchPrompts({ keyword = "", tag = [], category = ALL_PROMPTS_OPTION, page = 1, pageSize = 20 }: { keyword?: string; tag?: string[]; category?: string; page?: number; pageSize?: number } = {}) {
    const normalizedKeyword = keyword.trim().toLowerCase();
    const normalizedPage = Math.max(1, page);
    const normalizedPageSize = Math.max(1, Math.min(100, pageSize));
    const start = (normalizedPage - 1) * normalizedPageSize;
    const end = start + normalizedPageSize;
    const enabled = enabledSources();

    // 按源顺序切段：随应用发布的内置源走服务端分页，外链源仍由浏览器直连拉取，最后按原顺序合并这一页。
    const segments: { local: boolean; sources: PromptSource[] }[] = [];
    for (const source of enabled) {
        const local = isLocalBuiltInSource(source);
        const last = segments[segments.length - 1];
        if (last && last.local === local) last.sources.push(source);
        else segments.push({ local, sources: [source] });
    }

    let total = 0;
    const pageItems: Prompt[] = [];
    const tagSet = new Set<string>();
    const addTags = (tags: string[]) => { for (const name of tags) if (name) tagSet.add(name); };

    for (const segment of segments) {
        const segmentStart = total;
        const overlaps = segmentStart < end;
        if (segment.local) {
            // 先尝试服务端按页检索；接口不可用时回退到浏览器下载整份 JSON 的旧逻辑。
            const offset = overlaps ? Math.max(0, start - segmentStart) : 0;
            const limit = overlaps ? Math.max(0, end - Math.max(start, segmentStart)) : 0;
            const result = await fetchLocalPromptSegment(segment.sources, { keyword: normalizedKeyword, tags: tag, category, offset, limit });
            if (result) {
                total += result.total;
                addTags(result.tags);
                if (overlaps && result.items.length) pageItems.push(...result.items.slice(0, limit));
                continue;
            }
        }
        const bySource = await Promise.all(segment.sources.map(async (source) => {
            try { return await getSourcePrompts(source); } catch { return []; }
        }));
        const items = bySource.flat();
        const withoutTagFilter = filterPrompts(items, { keyword: normalizedKeyword, category, tags: [] });
        const filtered = filterPrompts(items, { keyword: normalizedKeyword, category, tags: tag });
        total += filtered.length;
        addTags(collectTags(withoutTagFilter));
        if (overlaps) pageItems.push(...filtered.slice(Math.max(0, start - segmentStart), Math.max(0, end - segmentStart)));
    }

    return {
        items: pageItems,
        tags: Array.from(tagSet),
        categories: enabled.map((source) => source.name),
        total,
    };
}

export async function fetchSourcePrompts(sourceId: string): Promise<Prompt[]> {
    const source = usePromptSourceStore.getState().sources.find((item) => item.id === sourceId);
    if (!source) throw new Error("提示词来源不存在");
    return getSourcePrompts(source);
}

export async function refreshSource(sourceId: string): Promise<PromptSourceRefreshResult> {
    const source = usePromptSourceStore.getState().sources.find((item) => item.id === sourceId);
    if (!source) throw new Error("提示词来源不存在");
    const result = await getOrStartRefresh(source);
    if (!result) throw new Error("提示词来源已更改，请重新拉取。");
    if (!result.success) throw new Error(result.lastError);
    return result;
}

export async function refreshAllSources(): Promise<PromptSourceRefreshSummary> {
    const results = await Promise.all(enabledSources().map(getOrStartRefresh));
    return summarizeRefresh(results);
}

export async function refreshDueSources(maxAgeMs: number): Promise<PromptSourceRefreshSummary> {
    const sources = await Promise.all(
        enabledSources().map(async (source) => {
            const cached = await readSourceCache(source);
            const lastSuccess = cached?.lastSuccessAt ? new Date(cached.lastSuccessAt).getTime() : 0;
            return !lastSuccess || Boolean(cached?.lastError) || Date.now() - lastSuccess >= maxAgeMs ? source : null;
        }),
    );
    const results = await Promise.all(sources.filter((source): source is PromptSource => Boolean(source)).map(getOrStartRefresh));
    return summarizeRefresh(results);
}

export async function fetchPromptSourceStatuses(): Promise<Record<string, PromptSourceStatus>> {
    const entries = await Promise.all(
        usePromptSourceStore.getState().sources.map(async (source) => {
            const cache = await readSourceCache(source);
            return [source.id, { sourceId: source.id, count: cache?.items?.length || 0, lastSuccessAt: cache?.lastSuccessAt || "", lastError: cache?.lastError ? refreshFailure : "" }] as const;
        }),
    );
    return Object.fromEntries(entries);
}

function summarizeRefresh(completed: (PromptSourceRefreshResult | null)[]): PromptSourceRefreshSummary {
    const results = completed.filter((result) => result !== null);
    return {
        results,
        total: results.reduce((total, item) => total + item.count, 0),
        successCount: results.filter((item) => item.success).length,
        failureCount: results.filter((item) => !item.success).length,
    };
}

function filterPrompts(items: Prompt[], options: { keyword: string; category: string; tags: string[] }) {
    const wantedTags = options.tags.length ? options.tags.map((tag) => tag.toLowerCase()) : [];
    return items.filter((item) => {
        if (isActiveOption(options.category) && item.category !== options.category) return false;
        if (wantedTags.length) {
            const itemTags = item.tags.map((tag) => tag.toLowerCase());
            if (!wantedTags.some((tag) => itemTags.includes(tag))) return false;
        }
        if (!options.keyword) return true;
        return [item.title, item.prompt, item.description, item.category, ...item.tags].join(" ").toLowerCase().includes(options.keyword);
    });
}

function collectTags(items: Prompt[]) {
    return Array.from(new Set(items.flatMap((item) => item.tags).filter(Boolean)));
}

function isActiveOption(value: string) {
    return value && value !== ALL_PROMPTS_OPTION && value !== "all";
}

export function formatPromptDate(value: string) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "" : new Intl.DateTimeFormat("zh-CN", { year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}
