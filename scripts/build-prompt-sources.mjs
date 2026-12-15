// 把上游提示词仓库的原始数据转换成内置源使用的标准 JSON 数组。
// 用法：node scripts/build-prompt-sources.mjs [输出目录]
// 大体积上游源支持用环境变量指向本地已克隆目录，避免重复下载：
//   JERMIC_README=... AIBOOST_PAGES_DIR=... XIANYU_PROMPTS_JSON=...
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outDir = path.resolve(process.argv[2] ?? path.join(root, "packages/workbench/public/prompt-sources"));

const MUSE_URL = "https://fastly.jsdelivr.net/gh/museaigen/awesome-muse-prompts@main/data/prompts.json";
const SONG_URL = "https://fastly.jsdelivr.net/gh/songtianlun/awesome-prompts@main/docs/data/cases.json";
const SONG_ASSET_BASE = "https://raw.githubusercontent.com/songtianlun/awesome-prompts/main/docs";

const JERMIC_REPO = "Jermic/awesome-aiart-pics-prompts";
const JERMIC_README_URL = `https://raw.githubusercontent.com/${JERMIC_REPO}/master/README.md`;
const AIBOOST_REPO = "ai-boost/awesome-image-video-prompts";
const AIBOOST_BRANCH = "main";
const AIBOOST_ASSET_BASE = `https://cdn.jsdelivr.net/gh/${AIBOOST_REPO}@${AIBOOST_BRANCH}/`;
const AIBOOST_PAGES = [
    "image-architecture", "image-brand", "image-character", "image-collage", "image-comic", "image-edit",
    "image-illustration", "image-infographic", "image-map", "image-photo-to-art", "image-photo-to-art-2",
    "image-portrait", "image-portrait-2", "image-portrait-3", "image-poster", "image-poster-2", "image-poster-3",
    "image-product", "image-realism", "image-realism-2", "image-ui-mockup",
    "video-action", "video-action-2", "video-action-3", "video-action-4", "video-animal", "video-anime", "video-anime-2",
    "video-cinematic", "video-cinematic-2", "video-cinematic-3", "video-commercial", "video-commercial-2", "video-dialogue",
    "video-music-dance", "video-nature", "video-scifi-fantasy", "video-scifi-fantasy-2", "video-vfx", "video-vfx-2",
    "video-vlog", "video-vlog-2", "video-vlog-3",
];
const XIANYU_REPO = "xianyu110/awesome-nanobananapro-prompts";
const XIANYU_PROMPTS_URL = `https://raw.githubusercontent.com/${XIANYU_REPO}/main/gpt4o-image-prompts-master/data/prompts.json`;
const XIANYU_ASSET_BASE = `https://cdn.jsdelivr.net/gh/${XIANYU_REPO}@main/gpt4o-image-prompts-master/`;

async function getJson(url) {
    const res = await fetch(url, { headers: { "user-agent": "infinite-canvas-build" } });
    if (!res.ok) throw new Error(`GET ${url} -> ${res.status}`);
    return res.json();
}

async function getText(url) {
    const res = await fetch(url, { headers: { "user-agent": "infinite-canvas-build" } });
    if (!res.ok) throw new Error(`GET ${url} -> ${res.status}`);
    return res.text();
}

async function readLocalOrFetch(localPath, url) {
    return localPath ? readFile(localPath, "utf8") : getText(url);
}

const str = (value) => (typeof value === "string" ? value.trim() : "");

/** 兼容字符串或 { zh, en } 双语对象。 */
function pick(value) {
    if (typeof value === "string") return value.trim();
    if (value && typeof value === "object") return str(value.zh) || str(value.en) || "";
    return "";
}

const TAG_RULES = [
    ["Poster", /poster|海报|宣传单|flyer|banner/i],
    ["Portrait", /portrait|人像|肖像|写真|自拍|selfie|headshot/i],
    ["UI", /\bui\b|user interface|界面|网页设计|app design|landing page|dashboard|ui-mockup/i],
    ["Illustration", /illustrat|插画|漫画|comic|anime|动漫|卡通|cartoon/i],
    ["Product", /product|产品|商品|电商|包装设计|packaging|e-?commerce/i],
    ["Infographic", /infographic|信息图|图解|图表|diagram|chart/i],
    ["Photography", /photo|摄影|胶片|cinematic|镜头/i],
    ["3D", /\b3d\b|3-d|渲染|render|isometric|等距/i],
];

function inferTags(text) {
    return TAG_RULES.filter(([, pattern]) => pattern.test(text)).map(([tag]) => tag);
}

function unique(list) {
    return [...new Set(list.map((item) => String(item ?? "").trim()).filter(Boolean))];
}

function compactItem(item) {
    const result = { id: item.id, title: item.title, prompt: item.prompt };
    for (const key of ["description", "coverUrl", "referenceImageUrls", "tags", "preview", "createdAt", "updatedAt", "author", "sourceUrl", "imageMode", "imageModel", "imageSize", "imageCount"]) {
        const value = item[key];
        if (Array.isArray(value) ? value.length : value) result[key] = value;
    }
    return result;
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

/** Jermic/awesome-aiart-pics-prompts：README 里按 `### [标题](链接)` 分块，每块带图片和代码块提示词。 */
async function buildJermic() {
    const text = await readLocalOrFetch(process.env.JERMIC_README, JERMIC_README_URL);
    const blocks = [];
    let current = null;
    let section = "";
    for (const line of text.split(/\r?\n/)) {
        if (/^## /.test(line) && !/^### /.test(line)) {
            section = line.slice(3).trim();
            continue;
        }
        if (/^### /.test(line)) {
            if (current) blocks.push(current);
            current = { head: line.slice(4).trim(), section, body: [] };
            continue;
        }
        if (current) current.body.push(line);
    }
    if (current) blocks.push(current);

    const items = [];
    const seenIds = new Map();
    for (let index = 0; index < blocks.length; index++) {
        const { head, section: owner, body } = blocks[index];
        const bodyText = body.join("\n");
        const link = /^\[([^\]]+)\]\(([^)]+)\)/.exec(head);
        const title = (link ? link[1] : head).replace(/[*_`]/g, "").trim();
        const pageUrl = link ? link[2].trim() : "";
        const code = /```[^\n]*\n([\s\S]*?)```/.exec(bodyText);
        const prompt = code ? code[1].trim() : "";
        if (!title || !prompt) continue;
        const images = [...bodyText.matchAll(/<img[^>]+src="([^"]+)"/g)].map((match) => match[1].trim()).filter(Boolean);
        const author = /\*\*作者\*\*[：:]\s*\[([^\]]+)\]\(([^)]+)\)/.exec(bodyText);
        const source = /\*\*来源\*\*[：:]\s*\[([^\]]+)\]\(([^)]+)\)/.exec(bodyText);
        const slug = pageUrl.split("/").filter(Boolean).pop() || `item-${index + 1}`;
        const baseId = `jermic-${slug}`;
        const seen = seenIds.get(baseId) || 0;
        seenIds.set(baseId, seen + 1);
        items.push(compactItem({
            id: seen ? `${baseId}-${seen + 1}` : baseId,
            title,
            prompt,
            coverUrl: images[0] || "",
            referenceImageUrls: unique(images.slice(1)).slice(0, 4),
            tags: unique(inferTags(`${title} ${prompt}`)),
            author: (author ? author[1] : owner).replace(/^@/, "").trim(),
            sourceUrl: source ? source[2].trim() : pageUrl,
        }));
    }
    return items;
}

function parseAiboostEntry(raw, pageName) {
    const head = /<a id="([^"]+)"><\/a>\s*###\s+(.+)/.exec(raw);
    if (!head) return null;
    const code = /```[^\n]*\n([\s\S]*?)```/.exec(raw);
    const prompt = code ? code[1].trim() : "";
    if (!prompt) return null;
    const image = /<img src="([^"]+)"/.exec(raw);
    let cover = image ? image[1].trim() : "";
    if (cover.startsWith("../../")) cover = cover.slice(6);
    if (cover.startsWith("previews/")) cover = `${AIBOOST_ASSET_BASE}${cover}`;
    const tags = unique([...raw.matchAll(/\[`([^`]+)`\]\(tags\.md#/g)].map((match) => match[1]));
    const category = pageName.replace(/^(image|video)-/, "").replace(/-\d+$/, "");
    const afterImage = raw.slice(raw.indexOf(image ? image[0] : head[2]));
    const lines = afterImage.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    const metaIndex = lines.findIndex((line) => line.includes(" · ") && line.includes("出处"));
    const description = metaIndex > 0
        ? lines.slice(1, metaIndex).filter((line) => !line.startsWith("<") && !line.startsWith("[")).join(" ").trim()
        : "";
    let imageModel = "";
    let imageMode = "";
    let sourceUrl = "";
    let author = "";
    if (metaIndex >= 0) {
        const parts = lines[metaIndex].split(" · ");
        imageModel = parts[0] || "";
        imageMode = parts[1] || "";
        const source = /出处:\s*\[([^\]]+)\]\(([^)]+)\)/.exec(lines[metaIndex]);
        if (source) {
            author = source[1].trim();
            sourceUrl = source[2].trim();
        }
    }
    return compactItem({
        id: `aiboost-${head[1].trim()}`,
        title: head[2].trim(),
        prompt,
        description,
        coverUrl: cover,
        tags: unique([...inferTags(`${head[2]} ${description} ${prompt}`), category, ...tags]),
        author,
        sourceUrl,
        imageMode,
        imageModel,
    });
}

/** ai-boost/awesome-image-video-prompts：按 pages/zh 分类页解析全部条目。 */
async function buildAiboost() {
    const localDir = process.env.AIBOOST_PAGES_DIR;
    const seen = new Set();
    const items = [];
    for (const page of AIBOOST_PAGES) {
        const text = await readLocalOrFetch(
            localDir ? path.join(localDir, `${page}.md`) : undefined,
            `https://raw.githubusercontent.com/${AIBOOST_REPO}/${AIBOOST_BRANCH}/pages/zh/${page}.md`,
        );
        for (const chunk of text.split(/(?=<a id="[^"]+"><\/a>\s*\r?\n###)/)) {
            const item = parseAiboostEntry(chunk, page);
            if (!item || seen.has(item.id)) continue;
            seen.add(item.id);
            items.push(item);
        }
    }
    return items;
}

/** xianyu110/awesome-nanobananapro-prompts：data/prompts.json，优先取中文提示词。 */
async function buildXianyu() {
    const text = await readLocalOrFetch(process.env.XIANYU_PROMPTS_JSON, XIANYU_PROMPTS_URL);
    const data = JSON.parse(text);
    const items = [];
    for (const item of Array.isArray(data?.items) ? data.items : []) {
        const prompts = Array.isArray(item.prompts) ? item.prompts : [];
        const prompt = str(prompts.find((value) => /[\u4e00-\u9fff]/.test(value)) || prompts[0]);
        const title = str(item.title);
        if (!title || !prompt) continue;
        const images = (Array.isArray(item.images) ? item.images : []).map((src) => `${XIANYU_ASSET_BASE}${str(src).replace(/^\/+/, "")}`);
        items.push(compactItem({
            id: `xianyu-${str(item.slug) || item.id}`,
            title,
            prompt,
            description: str(item.description),
            coverUrl: item.coverImage ? `${XIANYU_ASSET_BASE}${str(item.coverImage).replace(/^\/+/, "")}` : images[0] || "",
            referenceImageUrls: unique(images.slice(1)),
            tags: unique([...(Array.isArray(item.tags) ? item.tags : []), ...inferTags(`${title} ${prompt}`)]),
            author: str(item.source?.name),
            sourceUrl: str(item.source?.url),
            imageModel: str(item.model),
        }));
    }
    return items;
}

await mkdir(outDir, { recursive: true });
const outputs = {
    "museaigen-muse-prompts": await buildMuse(),
    "songtianlun-awesome-prompts": await buildSong(),
    "jermic-aiart-pics": await buildJermic(),
    "aiboost-image-video-prompts": await buildAiboost(),
    "xianyu-nanobanana-pro": await buildXianyu(),
};
for (const [id, items] of Object.entries(outputs)) {
    const file = path.join(outDir, `${id}.json`);
    await writeFile(file, `${JSON.stringify(items)}\n`, "utf8");
    console.log(`${id}: ${items.length} items -> ${path.relative(root, file)}`);
}
