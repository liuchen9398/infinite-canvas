/**
 * 进程内限流与登录失败锁定。
 * 单实例部署足够；重启后计数清零，只是把窗口重新开始，不影响安全性。
 */

export type RateGate = { locked: boolean; retryAfterSeconds: number };

type FailureEntry = { failures: number; lastAt: number; lockedUntil: number };
type WindowEntry = { count: number; resetAt: number };

const FAILURE_WINDOW_MS = 15 * 60_000;
const SHORT_LOCK_MS = 60_000;
const LONG_LOCK_MS = 5 * 60_000;
const MAX_ENTRIES = 10_000;

const failures = new Map<string, FailureEntry>();
const windows = new Map<string, WindowEntry>();

/** 查询某个 key 是否处于锁定状态。 */
export function checkLock(key: string, now = Date.now()): RateGate {
    const entry = failures.get(key);
    if (!entry) return { locked: false, retryAfterSeconds: 0 };
    if (now >= entry.lockedUntil && now - entry.lastAt > FAILURE_WINDOW_MS) {
        failures.delete(key);
        return { locked: false, retryAfterSeconds: 0 };
    }
    if (now < entry.lockedUntil) return { locked: true, retryAfterSeconds: Math.ceil((entry.lockedUntil - now) / 1000) };
    return { locked: false, retryAfterSeconds: 0 };
}

/** 记录一次失败：5 次锁 1 分钟，10 次锁 5 分钟（15 分钟无新失败自动清零）。 */
export function recordFailure(key: string, now = Date.now()): RateGate {
    const entry = failures.get(key) ?? { failures: 0, lastAt: now, lockedUntil: 0 };
    if (now >= entry.lockedUntil && now - entry.lastAt > FAILURE_WINDOW_MS) {
        entry.failures = 0;
        entry.lockedUntil = 0;
    }
    entry.failures += 1;
    entry.lastAt = now;
    if (entry.failures >= 10) entry.lockedUntil = now + LONG_LOCK_MS;
    else if (entry.failures >= 5) entry.lockedUntil = now + SHORT_LOCK_MS;
    failures.set(key, entry);
    if (failures.size > MAX_ENTRIES) pruneFailures(now);
    return { locked: now < entry.lockedUntil, retryAfterSeconds: Math.max(0, Math.ceil((entry.lockedUntil - now) / 1000)) };
}

/** 登录成功后清空该 key 的失败计数。 */
export function clearFailures(key: string) {
    failures.delete(key);
}

/** 当前失败次数（用于决定是否要求验证码）。 */
export function failureCount(key: string, now = Date.now()): number {
    const entry = failures.get(key);
    if (!entry) return 0;
    if (now >= entry.lockedUntil && now - entry.lastAt > FAILURE_WINDOW_MS) return 0;
    return entry.failures;
}

/** 固定窗口计数限流：超过 limit 返回 locked=true。 */
export function consumeWindow(key: string, limit: number, windowMs: number, now = Date.now()): RateGate {
    const entry = windows.get(key);
    if (!entry || now >= entry.resetAt) {
        windows.set(key, { count: 1, resetAt: now + windowMs });
        if (windows.size > MAX_ENTRIES) pruneWindows(now);
        return { locked: false, retryAfterSeconds: 0 };
    }
    if (entry.count >= limit) return { locked: true, retryAfterSeconds: Math.ceil((entry.resetAt - now) / 1000) };
    entry.count += 1;
    return { locked: false, retryAfterSeconds: 0 };
}

/** 仅测试用：清空内存里的全部限流状态。 */
export function resetRateLimits() {
    failures.clear();
    windows.clear();
}

function pruneFailures(now: number) {
    for (const [key, entry] of failures) {
        if (now >= entry.lockedUntil && now - entry.lastAt > FAILURE_WINDOW_MS) failures.delete(key);
    }
}

function pruneWindows(now: number) {
    for (const [key, entry] of windows) if (now >= entry.resetAt) windows.delete(key);
}
