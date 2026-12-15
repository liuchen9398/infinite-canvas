import { cn } from "@infinite-canvas/plugin-sdk/ui/utils";

/** 用户头像：设置了自定义头像显示图片，否则用昵称（没有昵称用用户名）首字母。 */
export function UserAvatar({ user, className }: { user: { username: string; nickname?: string | null; avatarUrl?: string | null }; className?: string }) {
    if (user.avatarUrl) return <img src={user.avatarUrl} alt="" className={cn("shrink-0 rounded-full object-cover", className)} />;
    const name = user.nickname || user.username;
    return <span className={cn("flex shrink-0 items-center justify-center rounded-full bg-stone-950 text-xs font-semibold text-white dark:bg-stone-100 dark:text-stone-950", className)}>{name.slice(0, 1).toUpperCase()}</span>;
}
