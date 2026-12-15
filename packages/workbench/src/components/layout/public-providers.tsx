import { appearanceVariables } from "@workbench/lib/plugin-appearance";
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
    useLayoutEffect(() => {
        const root = document.documentElement;
        root.classList.toggle("dark", theme === "dark");
        root.style.colorScheme = theme;
        if (!appearance || appearance.useDefaultColors) return;
        const variables = appearanceVariables(appearance);
        root.dataset.workbenchPalette = appearance.id;
        for (const [key, value] of Object.entries(variables)) root.style.setProperty(`--${key}`, value);
        return () => {
            delete root.dataset.workbenchPalette;
            for (const key of Object.keys(variables)) root.style.removeProperty(`--${key}`);
        };
    }, [appearance, theme]);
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
