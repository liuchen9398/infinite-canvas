import { Copy, FileText, FolderPlus, ImageOff, Loader2 } from "lucide-react";
import { useEffect, useState } from "react";

import { cn } from "@infinite-canvas/plugin-sdk/ui/utils";

import { resolvePromptImageUrl } from "@workbench/services/network/runtime";
import type { Prompt } from "@workbench/services/api/prompts";

/** 外链封面可能很慢，超时后先给失败提示，图片仍留在 DOM 里，晚到也能自动恢复。 */
const COVER_LOAD_TIMEOUT_MS = 12_000;

type PromptCardProps = {
    item: Prompt;
    onOpen: () => void;
    onCopy: () => void;
    onSave?: () => void;
    compact?: boolean;
};

export function PromptCard({ item, onOpen, onCopy, onSave, compact = false }: PromptCardProps) {
    const [imageState, setImageState] = useState<"loading" | "loaded" | "failed">("loading");
    const proxyUrl = resolvePromptImageUrl(item.coverUrl);
    const [imageSrc, setImageSrc] = useState(item.coverUrl);
    const [retriedThroughProxy, setRetriedThroughProxy] = useState(false);
    useEffect(() => {
        setImageSrc(item.coverUrl);
        setRetriedThroughProxy(false);
        setImageState("loading");
    }, [item.coverUrl]);
    const fallbackToProxy = () => {
        if (retriedThroughProxy || !proxyUrl || proxyUrl === item.coverUrl) return false;
        setImageSrc(proxyUrl);
        setRetriedThroughProxy(true);
        return true;
    };
    useEffect(() => {
        if (!item.coverUrl || imageState !== "loading") return;
        const timer = window.setTimeout(() => {
            if (!fallbackToProxy()) setImageState("failed");
        }, COVER_LOAD_TIMEOUT_MS);
        return () => window.clearTimeout(timer);
    }, [item.coverUrl, imageState, retriedThroughProxy, proxyUrl]);
    if (!compact) return (
        <article className="prompt-card group relative overflow-hidden rounded-lg">
            <button type="button" aria-label={item.title} className={cn("relative block w-full cursor-pointer text-left", item.coverUrl && imageState !== "loaded" && "aspect-[3/4]")} onClick={onOpen}>
                {item.coverUrl ? <>
                    <img src={imageSrc} alt={item.title}
                        className={cn("block h-auto w-full transition-opacity duration-300", imageState !== "loaded" && "absolute inset-0 h-full w-full object-cover opacity-0")}
                        loading="lazy" onLoad={() => setImageState("loaded")}
                        onError={() => { if (!fallbackToProxy()) setImageState("failed"); }} />
                    {imageState !== "loaded" && <span className="pointer-events-none absolute inset-0 grid place-items-center gap-1.5 bg-stone-100 p-4 text-stone-400 dark:bg-stone-900 dark:text-stone-500">
                        {imageState === "loading"
                            ? <><Loader2 aria-hidden className="size-5 animate-spin" /><span className="text-xs">加载中…</span></>
                            : <><ImageOff aria-hidden className="size-5" /><span className="text-xs">预览加载失败</span></>}
                    </span>}
                </>
                    : <span className="grid aspect-[4/3] w-full place-items-center gap-1.5 bg-stone-100 p-4 text-stone-400 dark:bg-stone-900 dark:text-stone-600"><FileText aria-hidden className="size-8" /><span className="text-xs">暂无预览</span></span>}
            </button>
            <div className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-col gap-2 bg-gradient-to-t from-black/75 via-black/40 to-transparent p-3 pt-10 opacity-0 transition-opacity duration-200 group-focus-within:opacity-100 group-hover:opacity-100">
                <h2 className="line-clamp-2 text-sm font-semibold text-white">{item.title}</h2>
                <div className="pointer-events-auto flex gap-1.5">
                    <button type="button" className="inline-flex h-7 items-center gap-1 rounded bg-white/15 px-2 text-xs text-white backdrop-blur transition hover:bg-white/30" onClick={onCopy}><Copy className="size-3.5" />复制</button>
                    {onSave ? <button type="button" className="inline-flex h-7 items-center gap-1 rounded bg-white/15 px-2 text-xs text-white backdrop-blur transition hover:bg-white/30" onClick={onSave}><FolderPlus className="size-3.5" />加入资产</button> : null}
                </div>
            </div>
        </article>
    );
    return (
        <article className="prompt-card group cursor-pointer overflow-hidden transition-transform duration-200 hover:-translate-y-1">
            <button type="button" aria-label={item.title} className="prompt-card-cover block cursor-pointer text-left" onClick={onOpen}>
                {item.coverUrl ? <img src={item.coverUrl} alt={item.title} className="aspect-square w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]" loading="lazy" />
                    : <span className="grid aspect-square w-full place-items-center bg-stone-100 text-stone-400 dark:bg-stone-900 dark:text-stone-600"><FileText className="size-8" /></span>}
            </button>
            <button type="button" className="block w-full cursor-pointer text-left" onClick={onOpen}>
                <div className="px-3 py-2.5"><h2 className="line-clamp-1 text-sm font-semibold text-stone-950 dark:text-stone-100">{item.title}</h2></div>
            </button>
        </article>
    );
}
