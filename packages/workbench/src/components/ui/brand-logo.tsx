import { useEffect } from "react";
import { cn } from "@infinite-canvas/plugin-sdk/ui/utils";
import { useSiteStore } from "@workbench/stores/use-site-store";

/**
 * 站点 Logo。管理员上传过自定义 logo 就显示图片（保留原色）；
 * 否则用内置 SVG 的 currentColor 蒙版，跟随文字颜色适配亮/暗主题。
 */
export function BrandLogo({ className, defaultClassName, alt = "" }: { className?: string; defaultClassName?: string; alt?: string }) {
    const logoUrl = useSiteStore((state) => state.logoUrl);
    // 第一个出现 logo 的页面负责把品牌配置拉回来（内部去重）。
    useEffect(() => { void useSiteStore.getState().load(); }, []);
    if (logoUrl) return <img src={logoUrl} alt={alt} className={cn("shrink-0 object-contain", className)} />;
    return <span aria-hidden className={cn("shrink-0 bg-current", defaultClassName ?? className)} style={{ mask: "url(/logo.svg) center / contain no-repeat" }} />;
}
