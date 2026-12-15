import { useEffect, useState } from "react";
import { ArrowRight, LogIn, Search } from "lucide-react";

import { Button } from "@infinite-canvas/plugin-sdk/ui/button";
import { Input } from "@infinite-canvas/plugin-sdk/ui/input";
import { PromptMasonry } from "@workbench/components/prompts/prompt-masonry";
import { PromptDetailDialog } from "@workbench/components/prompts/prompt-detail-dialog";
import { PromptFilterChips, filterTagsOf } from "@workbench/components/prompts/prompt-filter-chips";
import { useCopyText } from "@workbench/hooks/use-copy-text";
import { ALL_PROMPTS_OPTION, fetchPrompts, type Prompt } from "@workbench/services/api/prompts";
import { greeting } from "@workbench/lib/greeting";
import { BrandLogo } from "@workbench/components/ui/brand-logo";
import { useSiteStore } from "@workbench/stores/use-site-store";

/** 访客只展示首批素材，登录后再进完整素材库。 */
const LANDING_PROMPT_COUNT = 24;

/**
 * 未登录时的只读首页：素材库可以浏览和复制，任何创作动作都引导到登录。
 * 这里不初始化 storage / WebSocket，所以不会去碰任何用户数据。
 */
export default function LandingPage({ onSignIn }: { onSignIn: () => void }) {
    const [items, setItems] = useState<Prompt[]>([]);
    const [keyword, setKeyword] = useState("");
    const [materialFilter, setMaterialFilter] = useState<string | null>(null);
    const [loading, setLoading] = useState(true);
    const [failed, setFailed] = useState(false);
    const [selected, setSelected] = useState<Prompt | null>(null);
    const copyText = useCopyText();
    const siteName = useSiteStore((state) => state.name);

    useEffect(() => {
        let alive = true;
        const trimmed = keyword.trim();
        const tags = filterTagsOf(materialFilter);
        // 输入时防抖 300ms 再查，避免每敲一个字都发请求。
        const timer = window.setTimeout(() => {
            setLoading(true);
            fetchPrompts({ page: 1, pageSize: LANDING_PROMPT_COUNT, category: ALL_PROMPTS_OPTION, keyword: trimmed, tag: tags })
                .then((result) => { if (alive) { setItems(result.items); setFailed(false); } })
                .catch(() => { if (alive) setFailed(true); })
                .finally(() => { if (alive) setLoading(false); });
        }, trimmed ? 300 : 0);
        return () => { alive = false; window.clearTimeout(timer); };
    }, [keyword, materialFilter]);

    return <main className="h-dvh overflow-y-auto bg-background bg-[radial-gradient(#e5e7eb_1px,transparent_1px)] [background-size:16px_16px] text-foreground dark:bg-[radial-gradient(rgba(245,245,244,.16)_1px,transparent_1px)]">
        <div className="mx-auto w-full max-w-6xl px-6 pb-16 pt-8 sm:pt-12">
            <header className="flex items-center justify-between gap-3">
                <span className="flex items-center gap-2">
                    <BrandLogo className="size-9" defaultClassName="size-9 bg-stone-950 dark:bg-stone-100" />
                    <span className="text-sm font-semibold">{siteName}</span>
                </span>
                <div className="flex items-center gap-2">
                    <Button type="button" size="sm" onClick={onSignIn}>
                        <LogIn aria-hidden className="size-4" />
                        登录 / 注册
                    </Button>
                </div>
            </header>

            <section className="mt-14 text-center sm:mt-20">
                <h1 className="text-balance text-3xl font-semibold tracking-tight sm:text-[38px]">
                    {greeting()}，今天想要<span className="text-primary">创作</span>什么？
                </h1>
                <button type="button" onClick={onSignIn}
                    className="mx-auto mt-8 flex w-full max-w-3xl items-center gap-3 rounded-2xl border border-border bg-foreground/[0.03] px-5 py-4 text-left text-sm text-muted-foreground transition hover:border-foreground/30 hover:text-foreground">
                    <span className="min-w-0 flex-1 truncate">描述你想完成的任务…</span>
                    <span className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-foreground px-3 py-1.5 text-xs font-medium text-background">
                        开始创作
                        <ArrowRight aria-hidden className="size-3.5" />
                    </span>
                </button>
            </section>

            <section className="mt-16" aria-labelledby="landing-materials">
                <div className="flex flex-wrap items-end justify-between gap-3">
                    <div>
                        <h2 id="landing-materials" className="text-lg font-semibold">素材</h2>
                        <p className="mt-1 text-xs text-muted-foreground">来自提示词库</p>
                    </div>
                    <PromptFilterChips value={materialFilter} onChange={setMaterialFilter} className="flex-1" />
                    <label className="relative block w-full sm:w-64">
                        <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                        <Input
                            value={keyword}
                            onChange={(event) => setKeyword(event.target.value)}
                            placeholder="搜索素材…"
                            aria-label="搜索素材"
                            className="pl-9"
                        />
                    </label>
                </div>
                {loading ? <div className="mt-4 grid grid-cols-2 gap-4 lg:grid-cols-4">
                    {Array.from({ length: 8 }, (_, item) => <div key={item} className="aspect-square animate-pulse rounded-xl bg-foreground/[0.05]" />)}
                </div> : failed ? <p className="mt-4 rounded-xl border border-dashed border-border py-12 text-center text-sm text-muted-foreground">素材暂时无法加载</p> : items.length ? <div className="mt-4">
                    <PromptMasonry items={items} onOpen={setSelected} onCopy={(item) => void copyText(item.prompt, "提示词已复制")} onSave={onSignIn} />
                </div> : <p className="mt-4 rounded-xl border border-dashed border-border py-12 text-center text-sm text-muted-foreground">{keyword.trim() || materialFilter ? "没有找到匹配的素材" : "暂无素材"}</p>}
            </section>
        </div>
        <PromptDetailDialog prompt={selected} onClose={() => setSelected(null)} onCopy={(text) => void copyText(text, "提示词已复制")} onSaveAsset={onSignIn} />
    </main>;
}
