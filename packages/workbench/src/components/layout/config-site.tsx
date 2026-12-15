import { useEffect, useRef, useState } from "react";
import { ImagePlus, Loader2, RotateCcw } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@infinite-canvas/plugin-sdk/ui/button";
import { Input } from "@infinite-canvas/plugin-sdk/ui/input";
import { Label } from "@infinite-canvas/plugin-sdk/ui/label";
import { workbenchMessageOptions } from "@workbench/components/ui/sonner";
import { BrandLogo } from "@workbench/components/ui/brand-logo";
import { fetchSiteBranding, saveSiteBranding, type SiteBranding } from "@workbench/services/api/site";
import { useSiteStore } from "@workbench/stores/use-site-store";

const LOGO_ACCEPT = "image/svg+xml,image/png,image/jpeg,image/webp";
const FAVICON_ACCEPT = "image/svg+xml,image/png,image/x-icon,image/vnd.microsoft.icon,image/webp";

function readFileAsDataUrl(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error("读取图片失败。"));
        reader.readAsDataURL(file);
    });
}

/** 管理员站点品牌：平台名称、Logo 与 Favicon，一起保存。 */
export function ConfigSite() {
    const [loaded, setLoaded] = useState(false);
    const [name, setName] = useState("");
    const [logoPreview, setLogoPreview] = useState<string | null>(null);
    const [logoChanged, setLogoChanged] = useState(false);
    const [faviconPreview, setFaviconPreview] = useState<string | null>(null);
    const [faviconChanged, setFaviconChanged] = useState(false);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const logoInput = useRef<HTMLInputElement>(null);
    const faviconInput = useRef<HTMLInputElement>(null);

    const apply = (branding: SiteBranding) => {
        setName(branding.name);
        setLogoPreview(branding.logoUrl);
        setFaviconPreview(branding.faviconUrl);
        setLogoChanged(false);
        setFaviconChanged(false);
    };

    useEffect(() => {
        let alive = true;
        void fetchSiteBranding().then((branding) => {
            if (!alive) return;
            apply(branding);
            setLoaded(true);
        });
        return () => { alive = false; };
    }, []);

    const pick = async (kind: "logo" | "favicon", file: File | undefined) => {
        if (!file) return;
        setError(null);
        try {
            const dataUrl = await readFileAsDataUrl(file);
            if (kind === "logo") { setLogoPreview(dataUrl); setLogoChanged(true); }
            else { setFaviconPreview(dataUrl); setFaviconChanged(true); }
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : "读取图片失败。");
        }
    };

    const save = async () => {
        if (saving) return;
        setSaving(true);
        setError(null);
        try {
            const payload: { name?: string | null; logo?: string | null; favicon?: string | null } = { name: name.trim() };
            if (logoChanged) payload.logo = logoPreview;
            if (faviconChanged) payload.favicon = faviconPreview;
            const branding = await saveSiteBranding(payload);
            useSiteStore.getState().setBranding(branding);
            apply(branding);
            toast.success("站点品牌已保存", workbenchMessageOptions.success);
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : "保存失败，请稍后重试。");
        } finally {
            setSaving(false);
        }
    };

    const restore = () => {
        setName("无限画布");
        setLogoPreview(null);
        setLogoChanged(true);
        setFaviconPreview(null);
        setFaviconChanged(true);
    };

    if (!loaded) return <div className="flex items-center justify-center gap-2 py-10 text-sm text-(--channel-secondary)"><Loader2 aria-hidden className="size-4 animate-spin" />读取中…</div>;

    return <div className="thin-scrollbar min-h-0 flex-1 space-y-5 overflow-auto overscroll-contain">
        <p className="m-0 text-xs leading-5 text-(--channel-secondary)">平台名称、Logo 和 Favicon 会显示在登录页、导航栏、分享页和浏览器标签上，保存后全站立即生效。</p>

        <div className="space-y-1.5">
            <Label htmlFor="site-name" className="block text-xs text-(--channel-secondary)">平台名称</Label>
            <Input id="site-name" value={name} maxLength={30} placeholder="无限画布" disabled={saving} onChange={(event) => setName(event.target.value)} />
            <p className="m-0 text-xs text-(--channel-secondary)">最多 30 个字，留空会恢复为「无限画布」。</p>
        </div>

        <div className="space-y-2 rounded-lg border border-(--channel-line) p-3.5">
            <div className="flex items-start justify-between gap-3">
                <div>
                    <p className="m-0 text-sm font-medium">Logo</p>
                    <p className="m-0 mt-1 text-xs leading-5 text-(--channel-secondary)">支持 SVG / PNG / JPG / WebP，≤ 512KB。单色 SVG 会跟随主题自动变色；彩色图片按原色显示。</p>
                </div>
                <div className="flex size-16 shrink-0 items-center justify-center rounded-lg border border-(--channel-line) bg-stone-50 dark:bg-stone-900">
                    {logoPreview ? <img src={logoPreview} alt="Logo 预览" className="size-10 object-contain" />
                        : <BrandLogo className="size-10" defaultClassName="size-10 bg-stone-950 dark:bg-stone-100" />}
                </div>
            </div>
            <div className="flex flex-wrap gap-2">
                <input ref={logoInput} type="file" accept={LOGO_ACCEPT} className="hidden" onChange={(event) => { void pick("logo", event.target.files?.[0]); event.target.value = ""; }} />
                <Button type="button" variant="outline" size="xs" disabled={saving} onClick={() => logoInput.current?.click()}>
                    <ImagePlus aria-hidden className="size-3.5" />上传 Logo
                </Button>
                {logoPreview ? <Button type="button" variant="ghost" size="xs" disabled={saving} onClick={() => { setLogoPreview(null); setLogoChanged(true); }}>清除 Logo</Button> : null}
            </div>
        </div>

        <div className="space-y-2 rounded-lg border border-(--channel-line) p-3.5">
            <div className="flex items-start justify-between gap-3">
                <div>
                    <p className="m-0 text-sm font-medium">Favicon</p>
                    <p className="m-0 mt-1 text-xs leading-5 text-(--channel-secondary)">浏览器标签页小图标，支持 SVG / PNG / ICO / WebP，≤ 256KB，建议 32×32 或方形 SVG。</p>
                </div>
                <div className="flex size-16 shrink-0 items-center justify-center rounded-lg border border-(--channel-line) bg-stone-50 dark:bg-stone-900">
                    {faviconPreview ? <img src={faviconPreview} alt="Favicon 预览" className="size-8 object-contain" /> : <span className="text-[11px] text-(--channel-secondary)">默认</span>}
                </div>
            </div>
            <div className="flex flex-wrap gap-2">
                <input ref={faviconInput} type="file" accept={FAVICON_ACCEPT} className="hidden" onChange={(event) => { void pick("favicon", event.target.files?.[0]); event.target.value = ""; }} />
                <Button type="button" variant="outline" size="xs" disabled={saving} onClick={() => faviconInput.current?.click()}>
                    <ImagePlus aria-hidden className="size-3.5" />上传 Favicon
                </Button>
                {faviconPreview ? <Button type="button" variant="ghost" size="xs" disabled={saving} onClick={() => { setFaviconPreview(null); setFaviconChanged(true); }}>清除 Favicon</Button> : null}
            </div>
        </div>

        {error ? <p role="alert" className="m-0 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs leading-5 text-red-600 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-400">{error}</p> : null}

        <div className="flex items-center justify-between gap-2">
            <Button type="button" variant="ghost" size="xs" disabled={saving} onClick={restore}>
                <RotateCcw aria-hidden className="size-3.5" />恢复默认
            </Button>
            <Button type="button" size="sm" disabled={saving || !name.trim()} onClick={() => void save()}>
                {saving ? <Loader2 aria-hidden className="size-4 animate-spin" /> : null}
                保存
            </Button>
        </div>
    </div>;
}
