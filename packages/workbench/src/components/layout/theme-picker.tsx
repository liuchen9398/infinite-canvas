import { useState, type CSSProperties } from "react";
import { Check, Moon, Palette, Sun } from "lucide-react";

import { Popover, PopoverContent, PopoverTrigger } from "@infinite-canvas/plugin-sdk/ui/popover";
import { cn } from "@infinite-canvas/plugin-sdk/ui/utils";

import { THEME_PALETTES } from "@workbench/lib/theme-palettes";
import { useThemeStore, type ThemeName } from "@workbench/stores/use-theme-store";

const modeButtonClassName = "inline-flex h-6 items-center gap-1 rounded-md px-2 text-[11px] transition-colors";
const themeButtonClassName = "flex h-9 min-w-0 items-center gap-2 rounded-lg border px-2.5 text-left text-xs transition-colors";

/** 顶栏主题入口：切换明暗模式与 10 种内置主题色，覆盖全局背景、卡片、按钮、侧栏和画布配色。 */
export function ThemePicker({ className, style }: { className?: string; style?: CSSProperties }) {
    const palette = useThemeStore((state) => state.palette);
    const theme = useThemeStore((state) => state.theme);
    const [open, setOpen] = useState(false);

    const setMode = (next: ThemeName) => {
        if (next !== theme) useThemeStore.getState().setTheme(next);
    };

    return (
        <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>
                <button type="button" className={className} style={style} aria-label="主题" title="主题">
                    <Palette aria-hidden />
                </button>
            </PopoverTrigger>
            <PopoverContent align="end" sideOffset={6} collisionPadding={8} className="workbench-dialog w-72 rounded-xl p-3">
                <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-medium">主题</p>
                    <div className="flex items-center gap-0.5 rounded-lg bg-stone-100 p-0.5 dark:bg-stone-800" role="group" aria-label="明暗模式">
                        {([["light", "浅色", Sun], ["dark", "深色", Moon]] as const).map(([value, label, Icon]) => (
                            <button key={value} type="button" aria-pressed={theme === value} onClick={() => setMode(value)}
                                className={cn(modeButtonClassName, theme === value ? "bg-background font-medium text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}>
                                <Icon aria-hidden className="size-3.5" />
                                {label}
                            </button>
                        ))}
                    </div>
                </div>
                <p className="mt-1 mb-2.5 text-[11px] leading-4 text-muted-foreground">选择主题色，页面背景、卡片、按钮和画布配色会一起切换</p>
                <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="主题色">
                    {THEME_PALETTES.map((item) => {
                        const active = palette === item.id;
                        return <button key={item.id} type="button" aria-pressed={active}
                            className={cn(themeButtonClassName, active ? "border-foreground bg-foreground/[0.06] font-medium" : "border-border hover:bg-foreground/[0.04]")}
                            onClick={() => {
                                if (!active) useThemeStore.getState().setPalette(item.id);
                                setOpen(false);
                            }}>
                            <span aria-hidden className="size-4 shrink-0 rounded-full border border-black/10 shadow-sm dark:border-white/15" style={{ background: item.swatch }} />
                            <span className="min-w-0 flex-1 truncate">{item.name}</span>
                            {active ? <Check aria-hidden className="size-3.5 shrink-0" /> : null}
                        </button>;
                    })}
                </div>
            </PopoverContent>
        </Popover>
    );
}
