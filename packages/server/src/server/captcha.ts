import { createHash } from "node:crypto";
import { createChallenge, verifySolution } from "altcha-lib/v1";

/**
 * ALTCHA 工作量证明验证码：服务端签发 HMAC 签名的挑战，前端点一下后由浏览器算 PoW，
 * 提交时带 payload，由 verifySolution 在服务端校验。纯自托管、不依赖外部服务。
 */

const CAPTCHA_TTL_MS = 10 * 60_000;
const CAPTCHA_MAX_NUMBER = 100_000;

export type CaptchaChallenge = {
    algorithm: string;
    challenge: string;
    maxnumber?: number;
    salt: string;
    signature: string;
};

export async function createCaptcha(secret: string): Promise<CaptchaChallenge> {
    return createChallenge({
        algorithm: "SHA-256",
        hmacKey: secret,
        maxNumber: CAPTCHA_MAX_NUMBER,
        expires: new Date(Date.now() + CAPTCHA_TTL_MS),
    });
}

// 已用过的 payload 在有效期内不再接受，防止重放。
const used = new Map<string, number>();
let lastPrune = 0;

/** 校验前端提交的 payload；通过后该 payload 立即作废。 */
export async function verifyCaptcha(payload: unknown, secret: string): Promise<boolean> {
    if (typeof payload !== "string" || !payload || payload.length > 8192) return false;
    const now = Date.now();
    if (now - lastPrune > 30_000) {
        lastPrune = now;
        for (const [key, expiresAt] of used) if (expiresAt <= now) used.delete(key);
    }
    const key = createHash("sha256").update(payload).digest("hex");
    if (used.has(key)) return false;
    const ok = await verifySolution(payload, secret).catch(() => false);
    if (!ok) return false;
    used.set(key, now + CAPTCHA_TTL_MS + 60_000);
    return true;
}

/** 仅测试用：清空已用 payload 记录。 */
export function resetCaptchas() {
    used.clear();
    lastPrune = 0;
}
