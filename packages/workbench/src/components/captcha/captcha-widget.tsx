import { createElement, useEffect, useRef, useState } from "react";
import "altcha";
import "altcha/i18n/zh-cn";
import { cn } from "@infinite-canvas/plugin-sdk/ui/utils";

export type CaptchaProof = { captchaPayload: string };

/**
 * ALTCHA 人机验证：点一下复选框，浏览器在本地算 PoW，提交时把 payload 交给服务端 verifySolution 校验。
 * 纯自托管，不依赖任何外部脚本。
 */
export function CaptchaWidget({ onChange, className }: { onChange: (proof: CaptchaProof | null) => void; className?: string }) {
    const [payload, setPayload] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const widgetRef = useRef<HTMLElement | null>(null);
    const onChangeRef = useRef(onChange);
    onChangeRef.current = onChange;

    useEffect(() => {
        const el = widgetRef.current;
        if (!el) return;
        const onVerified = (event: Event) => {
            const detail = (event as CustomEvent<{ payload?: string }>).detail;
            const value = detail?.payload ?? (event as unknown as { payload?: string }).payload;
            if (value) {
                setPayload(value);
                setError(null);
            }
        };
        const onState = (event: Event) => {
            const state = (event as CustomEvent<{ state?: string }>).detail?.state;
            if (state === "error") setError("人机验证失败，请重试。");
        };
        // 挑战过期后自动换一张新挑战重新算，不用用户再点一次。
        const onExpired = () => {
            setPayload(null);
            try {
                const widget = el as HTMLElement & { reset?: () => void; verify?: () => Promise<unknown> };
                widget.reset?.();
                void widget.verify?.().catch(() => undefined);
            } catch { /* 下次提交会重新挂载组件 */ }
        };
        el.addEventListener("verified", onVerified);
        el.addEventListener("statechange", onState);
        el.addEventListener("expired", onExpired);
        return () => {
            el.removeEventListener("verified", onVerified);
            el.removeEventListener("statechange", onState);
            el.removeEventListener("expired", onExpired);
        };
    }, []);

    useEffect(() => {
        onChangeRef.current(payload ? { captchaPayload: payload } : null);
    }, [payload]);

    return <div className={cn("space-y-2", className)}>
        {createElement("altcha-widget", {
            ref: (node: HTMLElement | null) => { widgetRef.current = node; },
            challenge: "/api/auth/captcha",
            type: "checkbox",
            display: "standard",
            language: "zh-cn",
            // 让验证码卡片撑满和输入框一样宽（ALTCHA 默认 max-width 320px 且 host 是行内元素）。
            style: { display: "block", width: "100%", "--altcha-max-width": "100%" },
        })}
        {error ? <p className="text-center text-xs text-red-500">{error}</p> : null}
        <p className="text-center text-xs text-stone-400 dark:text-stone-500">点击上方复选框完成人机验证</p>
    </div>;
}
