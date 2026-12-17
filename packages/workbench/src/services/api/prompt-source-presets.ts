import { nanoid } from "nanoid";
import { BUILTIN_PROMPT_SOURCES } from "@infinite-canvas/shared/prompt-sources";

export type PromptSource = {
    id: string;
    name: string;
    url: string;
    homepage: string;
    enabled: boolean;
    builtIn: boolean;
};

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

export const DEFAULT_PROMPT_SOURCES: PromptSource[] = BUILTIN_PROMPT_SOURCES.map((source) => ({
    id: source.id,
    name: source.name,
    url: source.url,
    homepage: source.homepage,
    enabled: true,
    builtIn: true,
}));
