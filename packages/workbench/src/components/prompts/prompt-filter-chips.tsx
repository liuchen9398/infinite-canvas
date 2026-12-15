import { cn } from "@infinite-canvas/plugin-sdk/ui/utils";

export type MaterialFilter = { id: string; label: string; tags: string[] };

/** 常见素材类型筛选。tags 是各来源里实际使用的标签（含中英文/大小写变体），命中任意一个即算匹配。 */
export const MATERIAL_FILTERS: MaterialFilter[] = [
    { id: "poster", label: "海报", tags: ["Poster", "Posters & Typography", "poster"] },
    { id: "portrait", label: "人像", tags: ["人像", "Character", "Portrait", "portrait", "Fashion"] },
    { id: "ui", label: "UI 界面", tags: ["UI", "ui", "UI与界面", "UI & Interfaces"] },
    { id: "illustration", label: "插画", tags: ["Illustration", "Illustration & Art", "illustration"] },
    { id: "product", label: "产品", tags: ["Product", "Products & E-commerce", "product"] },
    { id: "infographic", label: "信息图", tags: ["Infographic", "infographic", "Charts & Infographics"] },
    { id: "photography", label: "摄影", tags: ["Photography & Realism", "Realistic", "photography"] },
    { id: "3d", label: "3D", tags: ["3D", "3d"] },
];

export function filterTagsOf(value: string | null): string[] {
    return value ? MATERIAL_FILTERS.find((item) => item.id === value)?.tags ?? [] : [];
}

/** 素材筛选标签：单选「全部」或某个类型，再次点击已选中的标签可取消。 */
export function PromptFilterChips({ value, onChange, className }: { value: string | null; onChange: (value: string | null) => void; className?: string }) {
    const chip = (active: boolean) => cn(
        "inline-flex h-7 shrink-0 items-center rounded-full border px-3 text-xs transition-colors",
        active ? "border-transparent bg-foreground font-medium text-background" : "border-border bg-foreground/[0.03] text-muted-foreground hover:border-foreground/30 hover:text-foreground",
    );
    return <div className={cn("flex min-w-0 flex-wrap items-center gap-1.5", className)} role="group" aria-label="素材类型筛选">
        <button type="button" aria-pressed={value === null} className={chip(value === null)} onClick={() => onChange(null)}>全部</button>
        {MATERIAL_FILTERS.map((item) => (
            <button key={item.id} type="button" aria-pressed={value === item.id} className={chip(value === item.id)} onClick={() => onChange(value === item.id ? null : item.id)}>
                {item.label}
            </button>
        ))}
    </div>;
}
