import type { PluginAppearance } from "@infinite-canvas/plugin-sdk";
import { create } from "zustand";
import { persist } from "zustand/middleware";

import type { ThemePaletteId } from "@workbench/lib/theme-palettes";

export type ThemeName = "light" | "dark";

type ThemeStore = {
    baseTheme: ThemeName;
    theme: ThemeName;
    appearance: PluginAppearance | null;
    selection: string | null;
    palette: ThemePaletteId;
    setTheme: (theme: ThemeName) => void;
    setPalette: (palette: ThemePaletteId) => void;
};

export const useThemeStore = create<ThemeStore>()(
    persist(
        (set) => ({
            baseTheme: "dark",
            theme: "dark",
            appearance: null,
            selection: null,
            palette: "default",
            setTheme: (baseTheme) => set({ baseTheme, selection: null }),
            // 选择内置主题色时取消插件主题选择，否则插件主题会覆盖调色板变量。
            setPalette: (palette) => set({ palette, selection: null }),
        }),
        { name: "infinite-canvas-v1:theme_store", version: 1, partialize: ({ baseTheme, selection, palette }) => ({ baseTheme, selection, palette }) },
    ),
);
