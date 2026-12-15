import { create } from "zustand";

import { DEFAULT_BRANDING, fetchSiteBranding, type SiteBranding } from "@workbench/services/api/site";

type SiteStore = SiteBranding & {
    loaded: boolean;
    /** 拉取站点品牌（多组件同时调用时去重）。 */
    load: () => Promise<void>;
    /** 管理员保存后直接应用新品牌。 */
    setBranding: (branding: SiteBranding) => void;
};

let loading: Promise<void> | undefined;

/** 品牌变化时同步浏览器标签页标题和 favicon。 */
function applyDocument(branding: SiteBranding) {
    if (typeof document === "undefined") return;
    if (branding.name) document.title = branding.name;
    let link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    if (!link) {
        link = document.createElement("link");
        link.rel = "icon";
        document.head.appendChild(link);
    }
    link.href = branding.faviconUrl ?? "/logo.svg";
}

export const useSiteStore = create<SiteStore>()((set) => ({
    ...DEFAULT_BRANDING,
    loaded: false,
    setBranding(branding) {
        applyDocument(branding);
        set({ ...branding, loaded: true });
    },
    load() {
        if (loading) return loading;
        loading = fetchSiteBranding().then(
            (branding) => {
                applyDocument(branding);
                set({ ...branding, loaded: true });
            },
            () => {
                set({ loaded: true });
            },
        ).finally(() => { loading = undefined; });
        return loading;
    },
}));
