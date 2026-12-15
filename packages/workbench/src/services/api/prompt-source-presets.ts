import { nanoid } from "nanoid";

export type PromptSource = {
    id: string;
    name: string;
    url: string;
    homepage: string;
    enabled: boolean;
    builtIn: boolean;
};

const PROMPT_REGISTRY_SOURCE_BASE = "https://raw.githubusercontent.com/yukkcat/image-prompts/main/dist/sources";

export function createPromptSource(source?: Partial<PromptSource>): PromptSource {
    return {
        id: source?.id?.trim() || nanoid(),
        name: source?.name?.trim() || "",
        url: source?.url?.trim() || "",
        homepage: source?.homepage?.trim() || "",
        enabled: source?.enabled ?? true,
        builtIn: source?.builtIn ?? false,
    };
}

export const DEFAULT_PROMPT_SOURCES: PromptSource[] = [
    registrySource("banana-prompt-quicker", "Banana Prompt Quicker", "https://glidea.github.io/banana-prompt-quicker/"),
    registrySource("davidwu-gpt-image2-prompts", "DavidWu GPT Image 2", "https://github.com/davidwuw0811-boop/awesome-gpt-image2-prompts"),
    registrySource("freestylefly-gpt-image-2", "Freestylefly GPT Image 2", "https://github.com/freestylefly/awesome-gpt-image-2"),
    registrySource("awesome-gpt-image", "Awesome GPT Image", "https://github.com/ZeroLu/awesome-gpt-image"),
    registrySource("awesome-gpt4o-image-prompts", "Awesome GPT-4o", "https://github.com/ImgEdify/Awesome-GPT4o-Image-Prompts"),
    registrySource("youmind-gpt-image-2", "YouMind GPT Image 2", "https://github.com/YouMind-OpenLab/awesome-gpt-image-2"),
    registrySource("youmind-nano-banana-pro", "YouMind Nano Banana Pro", "https://github.com/YouMind-OpenLab/awesome-nano-banana-pro-prompts"),
    // 下面几个源由 scripts/build-prompt-sources.mjs 从上游仓库转换后随应用一起发布，不依赖外链 JSON。
    localSource("museaigen-muse-prompts", "Muse AI Prompts", "https://github.com/museaigen/awesome-muse-prompts"),
    localSource("songtianlun-awesome-prompts", "Awesome Prompts", "https://github.com/songtianlun/awesome-prompts"),
    localSource("jermic-aiart-pics", "AI Art Pics Prompts", "https://github.com/Jermic/awesome-aiart-pics-prompts"),
    localSource("aiboost-image-video-prompts", "Awesome Image & Video Prompts", "https://github.com/ai-boost/awesome-image-video-prompts"),
    localSource("xianyu-nanobanana-pro", "Nano Banana Pro 案例库", "https://github.com/xianyu110/awesome-nanobananapro-prompts"),
];

function registrySource(id: string, name: string, homepage: string): PromptSource {
    return { id, name, url: `${PROMPT_REGISTRY_SOURCE_BASE}/${id}.json`, homepage, enabled: true, builtIn: true };
}

function localSource(id: string, name: string, homepage: string): PromptSource {
    return { id, name, url: `/prompt-sources/${id}.json`, homepage, enabled: true, builtIn: true };
}
