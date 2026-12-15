import { cn } from "@infinite-canvas/plugin-sdk/ui/utils";

/** 用户头像：设置了自定义头像显示图片，否则用用户名首字母。 */
export function UserAvatar({ user, className }: { user: { username: string; avatarUrl?: string | null }; className?: string }) {
    if (user.avatarUrl) return <img src={user.avatarUrl} alt="" className={cn("shrink-0 rounded-full object-cover", className)} />;
    return <span className={cn("flex shrink-0 items-center justify-center rounded-full bg-stone-950 text-xs font-semibold text-white dark:bg-stone-100 dark:text-stone-950", className)}>{user.username.slice(0, 1).toUpperCase()}</span>;
}
