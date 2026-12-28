"use client";

import { UserRound } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useTheme } from "next-themes";
import { type ChangeEvent, type FormEvent, useRef, useState } from "react";
import useSWR from "swr";
import { toast } from "@/components/toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { ChatModel } from "@/lib/ai/models";
import { READER_ID } from "@/lib/ai/reader-mode";
import type { UserProfile } from "@/lib/db/schema";
import { saveChatModelAsCookie } from "../../actions";
import {
  errorMessage,
  primaryStyle,
  requestSettings,
  selectStyle,
} from "../settings-client";

const profileUrl = "/api/settings/profile";
const avatarTypes = ["image/jpeg", "image/png", "image/webp"];
type Profile = Pick<
  UserProfile,
  "id" | "displayName" | "avatarUrl" | "preferences"
>;

export default function GeneralSettingsPage() {
  const {
    data: profile,
    error,
    isLoading,
    mutate,
  } = useSWR(profileUrl, requestSettings<Profile>);
  const {
    data: models,
    isLoading: loadingModels,
    mutate: reloadModels,
  } = useSWR("/api/settings/models", requestSettings<ChatModel[]>);
  const { setTheme, theme } = useTheme();
  const [name, setName] = useState<string | null>(null);
  const [saving, setSaving] = useState<
    "name" | "avatar" | "theme" | "defaultModel" | null
  >(null);
  const [failedAvatar, setFailedAvatar] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  if (isLoading && !profile) {
    return (
      <p aria-live="polite" className="text-muted-foreground text-sm">
        正在读取个人设置…
      </p>
    );
  }
  if (!profile?.id) {
    return (
      <div className="space-y-4">
        <p className="text-sm" role="alert">
          {errorMessage(error, "暂时无法读取个人设置，请检查网络后重试。")}
        </p>
        <Button
          className="min-h-11"
          onClick={() => mutate()}
          type="button"
          variant="outline"
        >
          重新加载
        </Button>
      </div>
    );
  }

  const busy = saving !== null;
  const currentName = profile.displayName ?? "";
  const defaultId = profile.preferences?.defaultModel;
  const available = Array.isArray(models)
    ? models.filter((model) => model.id !== READER_ID)
    : [];
  const selected = available.find((model) => model.id === defaultId);

  async function saveName(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (name === null || busy) {
      return;
    }
    setSaving("name");
    try {
      const saved = await requestSettings<Profile>(profileUrl, "PATCH", {
        displayName: name.trim(),
      });
      await mutate(saved, { revalidate: false });
      setName(null);
      toast({ type: "success", description: "已保存昵称。" });
    } catch (cause) {
      toast({
        type: "error",
        description: errorMessage(cause, "昵称保存失败，请重试。"),
      });
    } finally {
      setSaving(null);
    }
  }

  async function uploadAvatar(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file || busy) {
      return;
    }
    if (
      !avatarTypes.includes(file.type) ||
      !file.size ||
      file.size > 2 * 1024 * 1024
    ) {
      toast({
        type: "error",
        description: "请选择不超过 2 MB 的 JPEG、PNG 或 WebP 图片。",
      });
      return;
    }
    setSaving("avatar");
    try {
      const form = new FormData();
      form.append("file", file);
      const saved = await requestSettings<{ url: string }>(
        "/api/settings/avatar",
        "POST",
        form
      );
      await mutate(
        (previous) => previous && { ...previous, avatarUrl: saved.url },
        { revalidate: false }
      );
      setFailedAvatar(null);
      toast({ type: "success", description: "已更新头像。" });
    } catch (cause) {
      toast({
        type: "error",
        description: errorMessage(
          cause,
          "头像上传失败，请稍后重试或联系站点管理员确认图片存储配置。"
        ),
      });
    } finally {
      setSaving(null);
    }
  }

  async function savePreference(key: "theme" | "defaultModel", value: string) {
    if (busy || !value || value === READER_ID) {
      return;
    }
    setSaving(key);
    try {
      const saved = await requestSettings<Profile>(profileUrl, "PATCH", {
        preferences: { [key]: value },
      });
      await mutate(saved, { revalidate: false });
      if (key === "theme") {
        setTheme(value);
      } else {
        // Chat pages prefer the last local selection over the profile default.
        try {
          await saveChatModelAsCookie(value);
        } catch {
          toast({
            type: "error",
            description:
              "默认模型已保存。请返回聊天，在这台设备上手动选择一次。",
          });
          return;
        }
      }
      toast({
        type: "success",
        description: key === "theme" ? "已更换主题。" : "已更新默认模型。",
      });
    } catch (cause) {
      toast({
        type: "error",
        description: errorMessage(cause, "偏好设置保存失败，请重新选择。"),
      });
    } finally {
      setSaving(null);
    }
  }

  return (
    <div className="space-y-8">
      <section className="space-y-5">
        <h2 className="font-semibold text-lg">个人资料</h2>
        <div className="flex items-center gap-4">
          {profile.avatarUrl && failedAvatar !== profile.avatarUrl ? (
            <Image
              alt="当前头像"
              className="size-14 shrink-0 rounded-full object-cover"
              height={56}
              onError={() => setFailedAvatar(profile.avatarUrl)}
              src={profile.avatarUrl}
              width={56}
            />
          ) : (
            <span className="flex size-14 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
              <UserRound aria-hidden className="size-6" />
            </span>
          )}
          <div className="space-y-2">
            <input
              accept={avatarTypes.join(",")}
              aria-label="选择头像图片"
              className="hidden"
              onChange={uploadAvatar}
              ref={fileInput}
              type="file"
            />
            <Button
              className="min-h-11"
              disabled={busy}
              onClick={() => fileInput.current?.click()}
              type="button"
              variant="outline"
            >
              {saving === "avatar"
                ? "正在上传…"
                : profile.avatarUrl
                  ? "更换头像"
                  : "上传头像"}
            </Button>
            <p className="text-muted-foreground text-xs leading-5">
              头像使用公开链接。支持 JPEG、PNG、WebP，最大 2 MB。
            </p>
          </div>
        </div>
        <form className="space-y-2" onSubmit={saveName}>
          <label className="font-medium text-sm" htmlFor="displayName">
            昵称
          </label>
          <div className="flex flex-wrap gap-3">
            <Input
              autoComplete="nickname"
              className="h-11 min-w-0 flex-1"
              disabled={busy}
              id="displayName"
              maxLength={100}
              onChange={(event) => setName(event.target.value)}
              placeholder="在侧边栏显示的名称"
              value={name ?? currentName}
            />
            <Button
              className={primaryStyle}
              disabled={busy || (name ?? currentName).trim() === currentName}
              type="submit"
            >
              {saving === "name" ? "正在保存…" : "保存昵称"}
            </Button>
          </div>
        </form>
      </section>

      <section className="space-y-5 border-t pt-6">
        <h2 className="font-semibold text-lg">使用偏好</h2>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="font-medium text-sm" htmlFor="theme">
            显示主题
          </label>
          <div className="w-40 max-w-full">
            <select
              className={selectStyle}
              disabled={busy}
              id="theme"
              onChange={(event) => savePreference("theme", event.target.value)}
              value={theme ?? profile.preferences?.theme ?? "system"}
            >
              <option value="system">跟随系统</option>
              <option value="light">浅色</option>
              <option value="dark">深色</option>
            </select>
          </div>
        </div>
        <div className="space-y-2">
          <h3 className="font-medium text-sm" id="default-model-label">
            默认模型
          </h3>
          {loadingModels && !models ? (
            <p aria-live="polite" className="text-muted-foreground text-sm">
              正在读取可用模型…
            </p>
          ) : Array.isArray(models) ? (
            available.length ? (
              <>
                <select
                  aria-describedby="default-model-hint"
                  aria-labelledby="default-model-label"
                  className={selectStyle}
                  disabled={busy}
                  onChange={(event) =>
                    savePreference("defaultModel", event.target.value)
                  }
                  value={selected?.id ?? ""}
                >
                  <option disabled value="">
                    {defaultId ? "原模型不可用，请重新选择" : "请选择默认模型"}
                  </option>
                  {available.map((model) => (
                    <option key={model.id} value={model.id}>
                      {model.name} · {model.provider}
                    </option>
                  ))}
                </select>
                <p
                  className="text-muted-foreground text-xs leading-5"
                  id="default-model-hint"
                >
                  默认模型可用于生成对话标题和文档。聊天中手动切换模型后，这台设备会优先使用最近的选择。
                </p>
              </>
            ) : (
              <p className="text-muted-foreground text-sm leading-6">
                暂无已启用的模型。你仍可用「资料直查」检索原文。
              </p>
            )
          ) : (
            <div className="flex flex-wrap items-center gap-3">
              <p className="text-muted-foreground text-sm" role="alert">
                暂时无法读取可用模型。
              </p>
              <Button
                className="min-h-11"
                onClick={() => reloadModels()}
                type="button"
                variant="outline"
              >
                重试
              </Button>
            </div>
          )}
          <Link
            className="inline-flex min-h-11 items-center rounded-md font-medium text-sm text-teal-800 underline-offset-4 hover:underline dark:text-teal-300"
            href="/settings/providers"
          >
            {available.length ? "管理模型服务" : "连接模型"}
          </Link>
        </div>
      </section>
    </div>
  );
}
