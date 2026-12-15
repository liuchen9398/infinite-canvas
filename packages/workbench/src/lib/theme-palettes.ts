export type ThemePaletteId = "default" | "blue" | "cyan" | "teal" | "green" | "amber" | "orange" | "red" | "pink" | "violet";

export type ThemePaletteOption = {
    id: ThemePaletteId;
    name: string;
    /** 主题按钮里的色块展示色。 */
    swatch: string;
};

export const THEME_PALETTES: ThemePaletteOption[] = [
    { id: "default", name: "默认", swatch: "linear-gradient(135deg, #3f3f46, #0a0a0a)" },
    { id: "blue", name: "海洋蓝", swatch: "hsl(217 68% 48%)" },
    { id: "cyan", name: "天青", swatch: "hsl(193 72% 42%)" },
    { id: "teal", name: "青碧", swatch: "hsl(172 62% 38%)" },
    { id: "green", name: "翠绿", swatch: "hsl(150 58% 40%)" },
    { id: "amber", name: "琥珀", swatch: "hsl(38 82% 46%)" },
    { id: "orange", name: "珊瑚橙", swatch: "hsl(20 78% 50%)" },
    { id: "red", name: "朱砂红", swatch: "hsl(0 68% 48%)" },
    { id: "pink", name: "樱花粉", swatch: "hsl(334 70% 52%)" },
    { id: "violet", name: "紫罗兰", swatch: "hsl(265 65% 55%)" },
];

const PALETTE_HUES: Record<Exclude<ThemePaletteId, "default">, number> = {
    blue: 217,
    cyan: 193,
    teal: 172,
    green: 150,
    amber: 38,
    orange: 20,
    red: 0,
    pink: 334,
    violet: 265,
};

const STEPS = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950] as const;
const COLOR_FAMILIES = ["stone", "neutral", "zinc", "gray", "slate"] as const;

function hsl(hue: number, saturation: number, lightness: number, alpha?: number) {
    const h = ((hue % 360) + 360) % 360;
    return alpha === undefined ? `hsl(${h} ${saturation}% ${lightness}%)` : `hsl(${h} ${saturation}% ${lightness}% / ${alpha}%)`;
}

/**
 * 把主题色展开成完整的应用配色变量：语义色、侧栏、画布、Tailwind stone 色阶和点阵背景。
 * 返回 null 表示使用默认配色（不覆盖任何变量）。
 */
export function themePaletteVariables(id: ThemePaletteId, mode: "light" | "dark"): Record<string, string> | null {
    if (id === "default") return null;
    const hue = PALETTE_HUES[id];
    const light = mode === "light";

    const foreground = light ? hsl(hue, 28, 12) : hsl(hue, 24, 95);
    const background = light ? hsl(hue, 42, 94.5) : hsl(hue, 24, 8.5);
    const card = light ? hsl(hue, 50, 99.2) : hsl(hue, 22, 12);
    const popover = light ? hsl(hue, 50, 99.5) : hsl(hue, 22, 13.5);
    const secondary = light ? hsl(hue, 34, 89) : hsl(hue, 18, 18);
    const muted = light ? hsl(hue, 32, 89) : hsl(hue, 18, 18);
    const mutedForeground = light ? hsl(hue, 14, 40) : hsl(hue, 14, 68);
    const accent = light ? hsl(hue, 42, 86) : hsl(hue, 24, 21);
    const border = light ? hsl(hue, 24, 82) : hsl(hue, 16, 25);
    const input = light ? hsl(hue, 24, 82) : hsl(hue, 16, 28);
    const primary = light ? hsl(hue, 68, 44) : hsl(hue, 70, 62);
    const primaryForeground = light ? "#ffffff" : hsl(hue, 24, 10);
    const ring = light ? hsl(hue, 68, 48) : hsl(hue, 70, 60);
    const sidebar = light ? hsl(hue, 40, 92.5) : hsl(hue, 24, 10.5);
    const canvasBackground = light ? hsl(hue, 32, 91.5) : hsl(hue, 22, 7.5);
    const dot = light ? hsl(hue, 20, 50, 16) : hsl(hue, 45, 85, 18);
    // 主题背景：柔和渐变光晕铺底，再叠一层很淡的点阵纹理，避免全页只有点点阵列。
    const glowA = light ? hsl(hue, 88, 56, 22) : hsl(hue, 80, 60, 18);
    const glowB = light ? hsl(hue + 30, 82, 58, 14) : hsl(hue + 30, 75, 55, 11);
    const glowC = light ? hsl(hue - 30, 82, 58, 13) : hsl(hue - 30, 75, 55, 11);
    const backgroundImage = [
        `radial-gradient(72% 58% at 50% -8%, ${glowA}, transparent 72%)`,
        `radial-gradient(48% 42% at 100% 10%, ${glowB}, transparent 72%)`,
        `radial-gradient(44% 38% at 0% 96%, ${glowC}, transparent 72%)`,
        `radial-gradient(${dot} 1px, transparent 1px)`,
    ].join(", ");

    const scale = light
        ? [
            hsl(hue, 34, 99),
            hsl(hue, 34, 97.2),
            hsl(hue, 28, 93),
            hsl(hue, 20, 86),
            hsl(hue, 12, 62),
            hsl(hue, 12, 42),
            hsl(hue, 14, 34),
            hsl(hue, 18, 26),
            hsl(hue, 22, 18),
            foreground,
            hsl(hue, 28, 8),
        ]
        : [
            hsl(hue, 24, 96),
            hsl(hue, 20, 91),
            hsl(hue, 18, 82),
            hsl(hue, 16, 70),
            hsl(hue, 14, 58),
            hsl(hue, 14, 48),
            hsl(hue, 14, 38),
            hsl(hue, 15, 28),
            hsl(hue, 16, 20),
            hsl(hue, 18, 13),
            hsl(hue, 20, 8),
        ];

    const variables: Record<string, string> = {
        "--background": background,
        "--foreground": foreground,
        "--card": card,
        "--card-foreground": foreground,
        "--popover": popover,
        "--popover-foreground": foreground,
        "--primary": primary,
        "--primary-foreground": primaryForeground,
        "--secondary": secondary,
        "--secondary-foreground": foreground,
        "--muted": muted,
        "--muted-foreground": mutedForeground,
        "--accent": accent,
        "--accent-foreground": foreground,
        "--border": border,
        "--input": input,
        "--ring": ring,
        "--sidebar": sidebar,
        "--sidebar-foreground": foreground,
        "--sidebar-primary": primary,
        "--sidebar-primary-foreground": primaryForeground,
        "--sidebar-accent": accent,
        "--sidebar-accent-foreground": foreground,
        "--sidebar-border": border,
        "--sidebar-ring": ring,
        "--chart-1": hsl(hue, 68, light ? 46 : 60),
        "--chart-2": hsl(hue + 28, 62, light ? 42 : 64),
        "--chart-3": hsl(hue - 30, 58, light ? 42 : 64),
        "--chart-4": hsl(hue + 58, 55, light ? 46 : 68),
        "--chart-5": hsl(hue - 60, 52, light ? 46 : 68),
        "--workbench-elevated-panel": card,
        "--workbench-elevated-text": light ? hsl(hue, 22, 12, 88) : hsl(hue, 20, 95, 88),
        "--workbench-button-hover": `color-mix(in srgb, ${primary} 88%, ${card})`,
        "--workbench-button-focus": `color-mix(in srgb, ${primary} 60%, ${card})`,
        "--workbench-button-disabled-border": border,
        "--app-dot": dot,
        "--app-bg-image": backgroundImage,
        "--app-bg-size": "auto, auto, auto, var(--app-dot-size, 16px) var(--app-dot-size, 16px)",
        "--canvas-canvas-background": canvasBackground,
        "--canvas-canvas-dot": light ? hsl(hue, 16, 45, 28) : hsl(hue, 40, 85, 24),
        "--canvas-canvas-line": light ? hsl(hue, 16, 45, 12) : hsl(hue, 40, 85, 10),
        "--canvas-canvas-selectionStroke": light ? foreground : hsl(hue, 45, 92),
        "--canvas-canvas-selectionFill": light ? hsl(hue, 24, 15, 8) : hsl(hue, 45, 92, 12),
        "--canvas-node-label": mutedForeground,
        "--canvas-node-fill": secondary,
        "--canvas-node-panel": card,
        "--canvas-node-stroke": border,
        "--canvas-node-activeStroke": primary,
        "--canvas-node-placeholder": mutedForeground,
        "--canvas-node-text": foreground,
        "--canvas-node-muted": mutedForeground,
        "--canvas-node-faint": light ? hsl(hue, 12, 62) : hsl(hue, 12, 48),
        "--canvas-toolbar-panel": card,
        "--canvas-toolbar-border": border,
        "--canvas-toolbar-item": mutedForeground,
        "--canvas-toolbar-itemHover": secondary,
        "--canvas-toolbar-activeBg": accent,
        "--canvas-toolbar-activeText": foreground,
    };

    STEPS.forEach((step, index) => {
        for (const family of COLOR_FAMILIES) variables[`--color-${family}-${step}`] = scale[index];
    });
    return variables;
}
