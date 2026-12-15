import { useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { ImagePlus, LoaderCircle, RotateCcw } from "lucide-react";

import { Button } from "@infinite-canvas/plugin-sdk/ui/button";
import { Input } from "@infinite-canvas/plugin-sdk/ui/input";
import { Label } from "@infinite-canvas/plugin-sdk/ui/label";

import { updateProfile, type SessionUser } from "@workbench/services/auth/client";
import { useAuthStore } from "@workbench/stores/use-auth-store";

const MAX_AVATAR_BYTES = 1024 * 1024;
const ACCEPTED_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);
const MAX_NICKNAME_LENGTH = 30;

/** 编辑资料：昵称（展示名，不改登录用户名）与头像（PNG/JPG/WebP，≤1MB）。 */
export function EditProfileForm({ onSaved }: { onSaved: (user: SessionUser) => void }) {
    const user = useAuthStore((state) => state.user);
    const [nickname, setNickname] = useState(user?.nickname ?? "");
    // undefined = 不改头像；null = 清除头像；string = 新上传的 dataURL。
    const [avatarData, setAvatarData] = useState<string | null | undefined>(undefined);
    const [preview, setPreview] = useState<string | null>(user?.avatarUrl ?? null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const fileRef = useRef<HTMLInputElement>(null);
    if (!user) return null;

    const pickFile = (event: ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        event.target.value = "";
        if (!file) return;
        if (!ACCEPTED_TYPES.has(file.type)) { setError("仅支持 PNG、JPG、WebP 图片。"); return; }
        if (file.size > MAX_AVATAR_BYTES) { setError("头像不能超过 1MB。"); return; }
        const reader = new FileReader();
        reader.onload = () => {
            if (typeof reader.result !== "string") return;
            setAvatarData(reader.result);
            setPreview(reader.result);
            setError(null);
        };
        reader.onerror = () => setError("读取图片失败，请重试。");
        reader.readAsDataURL(file);
    };

    const resetAvatar = () => {
        setAvatarData(null);
        setPreview(null);
        setError(null);
    };

    const submit = async (event: FormEvent) => {
        event.preventDefault();
        if (busy) return;
        const trimmed = nickname.trim();
        if (trimmed.length > MAX_NICKNAME_LENGTH) { setError(`昵称不能超过 ${MAX_NICKNAME_LENGTH} 个字符。`); return; }
        if (/[\u0000-\u001f\u007f]/.test(trimmed)) { setError("昵称不能包含换行或控制字符。"); return; }
        const nicknameChanged = trimmed !== (user.nickname ?? "");
        if (!nicknameChanged && avatarData === undefined) { onSaved(user); return; }
        setBusy(true);
        setError(null);
        try {
            const payload: { nickname?: string | null; avatar?: string | null } = {};
            if (nicknameChanged) payload.nickname = trimmed || null;
            if (avatarData !== undefined) payload.avatar = avatarData;
            const result = await updateProfile(payload);
            if (result.ok) onSaved(result.user);
            else setError(result.message);
        } finally {
            setBusy(false);
        }
    };

    return <form onSubmit={submit} className="space-y-4">
        <div className="flex items-center gap-3">
            <span className="flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-full bg-stone-950 text-lg font-semibold text-white dark:bg-stone-100 dark:text-stone-950">
                {preview ? <img src={preview} alt="" className="size-full object-cover" /> : (user.nickname || user.username).slice(0, 1).toUpperCase()}
            </span>
            <div className="flex flex-col items-start gap-1.5">
                <div className="flex flex-wrap gap-1.5">
                    <Button type="button" variant="outline" size="xs" onClick={() => fileRef.current?.click()}>
                        <ImagePlus aria-hidden className="size-3.5" />
                        上传头像
                    </Button>
                    {preview ? <Button type="button" variant="ghost" size="xs" onClick={resetAvatar}>
                        <RotateCcw aria-hidden className="size-3.5" />
                        恢复默认
                    </Button> : null}
                </div>
                <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={pickFile} aria-label="选择头像图片" />
                <p className="text-[11px] leading-4 text-stone-500 dark:text-stone-400">支持 PNG、JPG、WebP，不超过 1MB</p>
            </div>
        </div>
        <div className="space-y-1.5">
            <Label htmlFor="profile-nickname" className="text-xs text-stone-500 dark:text-stone-400">昵称</Label>
            <Input id="profile-nickname" value={nickname} onChange={(event) => setNickname(event.target.value)} maxLength={MAX_NICKNAME_LENGTH} placeholder={user.username} autoComplete="nickname" className="h-9" />
            <p className="text-[11px] leading-4 text-stone-500 dark:text-stone-400">显示在账号菜单等位置，留空则显示登录用户名「{user.username}」</p>
            <p className="text-[11px] leading-4 text-stone-500 dark:text-stone-400">登录用户名固定为「{user.username}」，不可修改</p>
        </div>
        {error ? <p role="alert" className="text-xs text-destructive">{error}</p> : null}
        <Button type="submit" className="w-full" disabled={busy}>
            {busy ? <LoaderCircle aria-hidden className="animate-spin" /> : null}
            保存
        </Button>
    </form>;
}
