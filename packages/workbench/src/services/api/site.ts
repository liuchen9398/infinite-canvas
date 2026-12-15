export type SiteBranding = {
    name: string;
    logoUrl: string | null;
    faviconUrl: string | null;
};

export const DEFAULT_BRANDING: SiteBranding = {
    name: "无限画布",
    logoUrl: null,
    faviconUrl: null,
};

function parseBranding(data: { name?: unknown; logoUrl?: unknown; faviconUrl?: unknown } | null): SiteBranding {
    return {
        name: typeof data?.name === "string" && data.name.trim() ? data.name : DEFAULT_BRANDING.name,
        logoUrl: typeof data?.logoUrl === "string" && data.logoUrl ? data.logoUrl : null,
        faviconUrl: typeof data?.faviconUrl === "string" && data.faviconUrl ? data.faviconUrl : null,
    };
}

/** 站点品牌；单用户/旧版接口不存在（404）时回退默认品牌。 */
export async function fetchSiteBranding(): Promise<SiteBranding> {
    try {
        const response = await fetch("/api/site", { credentials: "same-origin", headers: { accept: "application/json" } });
        if (!response.ok) return DEFAULT_BRANDING;
        const data = (await response.json().catch(() => null)) as { name?: unknown; logoUrl?: unknown; faviconUrl?: unknown } | null;
        return parseBranding(data);
    } catch {
        return DEFAULT_BRANDING;
    }
}

export async function saveSiteBranding(payload: { name?: string | null; logo?: string | null; favicon?: string | null }): Promise<SiteBranding> {
    const response = await fetch("/api/admin/site/branding", {
        method: "PUT",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
    });
    const data = (await response.json().catch(() => null)) as { ok?: unknown; name?: unknown; logoUrl?: unknown; faviconUrl?: unknown; error?: { message?: unknown } } | null;
    if (!response.ok || data?.ok === false) {
        throw new Error(typeof data?.error?.message === "string" && data.error.message ? data.error.message : "站点品牌保存失败，请稍后重试。");
    }
    return parseBranding(data);
}
