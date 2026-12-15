/**
 * 登录态客户端。会话由服务端签发 HttpOnly cookie，这里只负责读写状态。
 */

export type SessionUser = {
    id: string;
    /** 登录用户名，固定不可修改。 */
    username: string;
    /** 展示昵称；未设置时为 null，界面回退显示用户名。 */
    nickname?: string | null;
    role: "user" | "admin";
    /** 可用积分；服务端未启用积分时为 null。 */
    credits?: number | null;
    /** 管理员设的临时密码还没改：登录后必须先改密。 */
    mustChangePassword?: boolean;
    /** 自定义头像地址；未设置时为 null。 */
    avatarUrl?: string | null;
};

export type MeResult = { status: "signed-in"; user: SessionUser } | { status: "signed-out" } | { status: "no-auth" } | { status: "unavailable" };

export type RegistrationMode = "closed" | "open" | "invite";
export type AuthConfig = { registerEnabled: boolean; registrationMode: RegistrationMode; requireInvite: boolean };

type AuthorizeResult = { ok: true; user: SessionUser } | { ok: false; message: string; code?: string; captchaRequired?: boolean };
type CaptchaProof = { captchaPayload: string };

/** 结构对不上说明前后端版本不匹配，宁可当成未登录也别带着半个身份进应用。 */
function parseUser(value: Partial<SessionUser> | undefined): SessionUser | null {
    if (typeof value?.id !== "string" || !value.id || typeof value.username !== "string" || !value.username) return null;
    return {
        id: value.id,
        username: value.username,
        nickname: typeof value.nickname === "string" && value.nickname ? value.nickname : null,
        role: value.role === "admin" ? "admin" : "user",
        credits: typeof value.credits === "number" ? value.credits : null,
        mustChangePassword: value.mustChangePassword === true,
        avatarUrl: typeof value.avatarUrl === "string" && value.avatarUrl ? value.avatarUrl : null,
    };
}

export async function fetchMe(): Promise<MeResult> {
    try {
        const response = await fetch("/api/auth/me", { credentials: "same-origin", headers: { accept: "application/json" } });
        if (response.status === 401) return { status: "signed-out" };
        // 404 表示服务未启用登录（本地 CLI 用法），直接放行。
        if (response.status === 404) return { status: "no-auth" };
        if (!response.ok) return { status: "unavailable" };
        const data = (await response.json()) as { user?: Partial<SessionUser> };
        const user = parseUser(data.user);
        return user ? { status: "signed-in", user } : { status: "signed-out" };
    } catch {
        return { status: "unavailable" };
    }
}

/** 注册开放与否由服务端注册模式控制（关闭/开放/邀请码），登录页据此决定显示什么。 */
export async function fetchAuthConfig(): Promise<AuthConfig> {
    const closed: AuthConfig = { registerEnabled: false, registrationMode: "closed", requireInvite: false };
    try {
        const response = await fetch("/api/auth/config", { credentials: "same-origin", headers: { accept: "application/json" } });
        if (!response.ok) return closed;
        const data = (await response.json()) as { registerEnabled?: unknown; registrationMode?: unknown; requireInvite?: unknown };
        const mode = data.registrationMode === "open" || data.registrationMode === "invite" ? data.registrationMode : data.registerEnabled === true ? "open" : "closed";
        return { registerEnabled: mode !== "closed", registrationMode: mode, requireInvite: mode === "invite" };
    } catch {
        return closed;
    }
}

async function authorize(path: "/api/auth/login" | "/api/auth/register", credentials: { username: string; password: string; inviteCode?: string } & Partial<CaptchaProof>): Promise<AuthorizeResult> {
    try {
        const response = await fetch(path, {
            method: "POST",
            credentials: "same-origin",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(credentials),
        });
        const data = (await response.json().catch(() => null)) as { ok?: unknown; user?: Partial<SessionUser>; error?: { code?: unknown; message?: unknown }; captchaRequired?: unknown } | null;
        if (response.ok && data?.ok !== false) {
            const user = parseUser(data?.user);
            return user ? { ok: true, user } : { ok: false, message: "登录失败，请稍后重试。" };
        }
        if (response.status === 404) return { ok: false, message: "登录功能暂不可用。" };
        const code = typeof data?.error?.code === "string" ? data.error.code : undefined;
        // 服务端已经把错误文案写成人话，直接透传；没有就按状态码兜底。
        const message = typeof data?.error?.message === "string" && data.error.message
            ? data.error.message
            : response.status === 401
                ? "用户名或密码不正确。"
                : "操作失败，请稍后重试。";
        return { ok: false, message, code, captchaRequired: data?.captchaRequired === true || code === "CAPTCHA_REQUIRED" || code === "CAPTCHA_INVALID" };
    } catch {
        return { ok: false, message: "无法连接到服务，请稍后重试。" };
    }
}

export function signIn(username: string, password: string, captcha?: CaptchaProof): Promise<AuthorizeResult> {
    return authorize("/api/auth/login", { username, password, ...(captcha ?? {}) });
}

export function register(username: string, password: string, inviteCode?: string, captcha?: CaptchaProof): Promise<AuthorizeResult> {
    return authorize("/api/auth/register", { username, password, ...(inviteCode ? { inviteCode } : {}), ...(captcha ?? {}) });
}

export async function signOut(): Promise<void> {
    await fetch("/api/auth/logout", { method: "POST", credentials: "same-origin" }).catch(() => undefined);
}

/** 改密码：成功返回新的用户视图（服务端会同时换发会话 cookie）。 */
export async function changePassword(currentPassword: string, newPassword: string): Promise<AuthorizeResult> {
    try {
        const response = await fetch("/api/auth/password", {
            method: "POST",
            credentials: "same-origin",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ currentPassword, newPassword }),
        });
        const data = (await response.json().catch(() => null)) as { ok?: unknown; user?: Partial<SessionUser>; error?: { code?: unknown; message?: unknown } } | null;
        if (response.ok && data?.ok !== false) {
            const user = parseUser(data?.user);
            return user ? { ok: true, user } : { ok: false, message: "密码已修改，请重新登录。" };
        }
        return {
            ok: false,
            message: typeof data?.error?.message === "string" && data.error.message ? data.error.message : "密码没有修改成功，请稍后重试。",
            code: typeof data?.error?.code === "string" ? data.error.code : undefined,
        };
    } catch {
        return { ok: false, message: "无法连接到服务，请稍后重试。" };
    }
}

/** 更新资料：昵称（空字符串/null 清除，回退显示登录用户名）和头像（base64 dataURL，null 表示清除头像）。 */
export async function updateProfile(payload: { nickname?: string | null; avatar?: string | null }): Promise<AuthorizeResult> {
    try {
        const response = await fetch("/api/auth/profile", {
            method: "PUT",
            credentials: "same-origin",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(payload),
        });
        const data = (await response.json().catch(() => null)) as { ok?: unknown; user?: Partial<SessionUser>; error?: { code?: unknown; message?: unknown } } | null;
        if (response.ok && data?.ok !== false) {
            const user = parseUser(data?.user);
            return user ? { ok: true, user } : { ok: false, message: "资料已更新，请刷新页面。" };
        }
        return {
            ok: false,
            message: typeof data?.error?.message === "string" && data.error.message ? data.error.message : "资料没有保存成功，请稍后重试。",
            code: typeof data?.error?.code === "string" ? data.error.code : undefined,
        };
    } catch {
        return { ok: false, message: "无法连接到服务，请稍后重试。" };
    }
}
