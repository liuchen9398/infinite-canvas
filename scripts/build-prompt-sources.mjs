// 把上游提示词仓库的原始数据转换成内置源使用的标准 JSON 数组。
// 用法：node scripts/build-prompt-sources.mjs [输出目录]
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outDir = path.resolve(process.argv[2] ?? path.join(root, "packages/workbench/public/prompt-sources"));

const MUSE_URL = "https://fastly.jsdelivr.net/gh/museaigen/awesome-muse-prompts@main/data/prompts.json";
const SONG_URL = "https://fastly.jsdelivr.net/gh/songtianlun/awesome-prompts@main/docs/data/cases.json";
const SONG_ASSET_BASE = "https://raw.githubusercontent.com/songtianlun/awesome-prompts/main/docs";

async function getJson(url) {
    const res = await fetch(url, { headers: { "user-agent": "infinite-canvas-build" } });
    if (!res.ok) throw new Error(`GET ${url} -> ${res.status}`);
    return res.json();
}

const str = (value) => (typeof value === "string" ? value.trim() : "");

/** 兼容字符串或 { zh, en } 双语对象。 */
function pick(value) {
    if (typeof value === "string") return value.trim();
    if (value && typeof value === "object") return str(value.zh) || str(value.en) || "";
    return "";
}

async function buildMuse() {
    const data = await getJson(MUSE_URL);
    const list = Array.isArray(data?.prompts) ? data.prompts : [];
    return list.map((item) => {
        const title = str(item.titleZh) || str(item.titleEn) || str(item.slug);
        const prompt = str(item.promptZh) || str(item.promptEn);
        if (!title || !prompt) return null;
        const tags = Array.isArray(item.tagsZh) && item.tagsZh.length ? item.tagsZh : Array.isArray(item.tagsEn) ? item.tagsEn : [];
        return {
            id: `muse-${str(item.slug) || title}`,
            title,
            prompt,
            description: tags.join(" · "),
            coverUrl: str(item.coverUrl),
            referenceImageUrls: [],
            tags: tags.map(String),
            preview: "",
            createdAt: str(item.updatedAt),
            updatedAt: str(item.updatedAt),
            author: str(item.modelName),
            sourceUrl: str(item.sourceUrl) || str(item.urlZh) || str(item.urlEn),
            imageMode: str(item.kind),
            imageModel: str(item.modelName),
            imageSize: str(item.ratio),
            imageCount: 1,
        };
    }).filter(Boolean);
}

async function buildSong() {
    const data = await getJson(SONG_URL);
    const list = Array.isArray(data?.cases) ? data.cases : [];
    const asset = (src) => {
        const value = str(src);
        if (!value) return "";
        if (/^https?:\/\//i.test(value)) return value;
        return `${SONG_ASSET_BASE}${value.startsWith("/") ? "" : "/"}${value}`;
    };
    return list.map((item) => {
        const title = pick(item.title) || str(item.id);
        const prompt = str(item.prompt_translations?.zh) || str(item.prompt);
        if (!title || !prompt) return null;
        const images = Array.isArray(item.images) ? item.images : [];
        const outputs = images.filter((img) => img && (!img.role || img.role === "output"));
        const references = images.filter((img) => img && img.role && img.role !== "output");
        return {
            id: `song-${str(item.id) || title}`,
            title,
            prompt,
            description: pick(item.description),
            coverUrl: asset(outputs[0]?.src),
            referenceImageUrls: references.map((img) => asset(img.src)).filter(Boolean),
            tags: Array.isArray(item.tags) ? item.tags.map(String) : [],
            preview: "",
            createdAt: "",
            updatedAt: "",
            author: str(item.source?.author),
            sourceUrl: str(item.source?.url) || str(item.source?.author_url),
            imageMode: str(item.modality),
            imageModel: str(item.model),
            imageSize: "",
            imageCount: outputs.length || undefined,
        };
    }).filter(Boolean);
}

await mkdir(outDir, { recursive: true });
const outputs = {
    "museaigen-muse-prompts": await buildMuse(),
    "songtianlun-awesome-prompts": await buildSong(),
};
for (const [id, items] of Object.entries(outputs)) {
    const file = path.join(outDir, `${id}.json`);
    await writeFile(file, `${JSON.stringify(items, null, 1)}\n`, "utf8");
    console.log(`${id}: ${items.length} items -> ${path.relative(root, file)}`);
}
