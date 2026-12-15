export type NetworkAdapter = {
    /**
     * 决定当前入口是否展示浏览器专用代理设置。
     */
    kind: "browser" | "server";
    /**
     * 将外部地址映射到当前入口的请求路径，本地素材地址保持不变。
     */
    url: (url: string, mode?: "sync") => string;
};

export let network: NetworkAdapter;

/**
 * 未执行完整启动流程的场景（如未登录的落地页加载提示词源）network 还没初始化，
 * 此时按原地址请求；初始化后仍走对应适配器的映射。
 */
export function resolveNetworkUrl(url: string, mode?: "sync"): string {
    return network ? network.url(url, mode) : url;
}

export function initializeNetwork(adapter: NetworkAdapter) {
    if (network) throw new Error("NETWORK_ALREADY_INITIALIZED");
    network = adapter;
}

/**
 * 素材封面走服务端代理：X/Twitter、GitHub raw 等图床在部分网络下直连会被掐断，
 * 交给 NAS 服务端（已配置出口代理）转发并缓存。浏览器独立版没有该接口，保持原地址。
 */
export function resolvePromptImageUrl(url: string): string {
    if (!url || !/^https?:\/\//i.test(url)) return url;
    if (typeof window === "undefined" || !(window as Window & { __CANVAS_SERVER__?: boolean }).__CANVAS_SERVER__) return url;
    try {
        if (new URL(url).origin === window.location.origin) return url;
    } catch {
        return url;
    }
    return `/api/public/prompt-image?url=${encodeURIComponent(url)}`;
}
