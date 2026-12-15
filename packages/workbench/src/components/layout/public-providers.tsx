import { appearanceVariables } from "@workbench/lib/plugin-appearance";
import { themePaletteVariables } from "@workbench/lib/theme-palettes";
import { type ReactNode, useLayoutEffect } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TooltipProvider } from "@infinite-canvas/plugin-sdk/ui/tooltip";

import { Toaster } from "@workbench/components/ui/sonner";
import { useThemeStore } from "@workbench/stores/use-theme-store";

const publicQueryClient = new QueryClient({
    defaultOptions: {
        queries: {
            staleTime: 30_000,
            retry: false,
            refetchOnWindowFocus: false,
        },
    },
});

export function useApplyTheme() {
    const theme = useThemeStore((state) => state.theme);
    const appearance = useThemeStore((state) => state.appearance);
    const palette = useThemeStore((state) => state.palette);
    useLayoutEffect(() => {
        const root = document.documentElement;
        root.classList.toggle("dark", theme === "dark");
        root.style.colorScheme = theme;
        // 插件主题优先；没有插件主题时套用内置主题色，默认主题不覆盖 CSS 变量。
        const appearanceVars = appearance && !appearance.useDefaultColors ? appearanceVariables(appearance) : null;
        const variables = appearanceVars ?? themePaletteVariables(palette, theme);
        const marker = appearanceVars ? appearance!.id : variables ? `theme:${palette}` : null;
        if (marker) root.dataset.workbenchPalette = marker;
        else delete root.dataset.workbenchPalette;
        if (!variables) return;
        // 插件着色表的 key 不带前缀，内置主题直接给出完整变量名，这里统一补齐。
        const entries = Object.entries(variables).map(([key, value]) => [key.startsWith("--") ? key : `--${key}`, value] as const);
        for (const [key, value] of entries) root.style.setProperty(key, value);
        return () => {
            if (marker && root.dataset.workbenchPalette === marker) delete root.dataset.workbenchPalette;
            for (const [key] of entries) root.style.removeProperty(key);
        };
    }, [appearance, palette, theme]);
}

/**
 * 公开页面（访客首页/登录/分享/条款）用的轻量 Provider：
 * 只提供 QueryClient、Tooltip、Toaster 与主题同步，不引入插件/积分/存储等登录态模块图。
 */
export function PublicProviders({ children }: { children: ReactNode }) {
    useApplyTheme();
    return (
        <QueryClientProvider client={publicQueryClient}>
            <TooltipProvider>
                {children}
                <Toaster />
            </TooltipProvider>
        </QueryClientProvider>
    );
}
