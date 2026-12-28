"use client";

import { ChevronRight, Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { useState } from "react";
import useSWR, { useSWRConfig } from "swr";
import { toast } from "@/components/toast";
import { Button } from "@/components/ui/button";
import {
  errorMessage,
  primaryStyle,
  requestSettings,
} from "../settings-client";
import { DeleteButton } from "./delete-button";
import { type Provider, protocols, providerUrl } from "./provider";
import { ProviderForm } from "./provider-form";
import { ProviderModels } from "./provider-models";

type View = "list" | "new" | { id: string; editing: boolean };

function ConnectionGuide() {
  const { data: session } = useSession();

  return (
    <div className="space-y-5">
      <div>
        <h2 className="font-semibold text-lg">连接模型</h2>
        <p className="mt-2 text-muted-foreground text-sm leading-6">
          「资料直查」无需密钥，可以直接查阅原文。想让模型生成回答，请使用你在模型服务商处申请的
          API 密钥。
        </p>
      </div>
      <ol className="space-y-3 text-sm leading-6">
        {[
          "在服务商控制台准备接口地址、API 密钥和模型 ID。",
          "添加服务商，按接口协议填写连接信息，再添加并启用模型。",
          "返回聊天，在输入框下方选择刚添加的模型。",
        ].map((step, index) => (
          <li className="flex items-start gap-3" key={step}>
            <span
              aria-hidden
              className="flex size-6 shrink-0 items-center justify-center rounded-full bg-teal-800/10 font-medium text-teal-800 text-xs dark:bg-teal-300/10 dark:text-teal-300"
            >
              {index + 1}
            </span>
            {step}
          </li>
        ))}
      </ol>
      <div className="space-y-2 border-t pt-4 text-muted-foreground text-sm leading-6">
        <p>
          调用费用由服务商按你的账户计收。Terra Chat
          在服务器上加密保存密钥。调用模型时，密钥、对话内容和相关资料片段会发送到你配置的接口。
        </p>
        {session?.user.type === "guest" && (
          <p>
            你正在使用访客账号，清除浏览器数据后可能无法再管理密钥。建议
            <Link
              className="relative font-medium text-teal-800 underline underline-offset-4 after:absolute after:-inset-y-3 after:inset-x-0 dark:text-teal-300"
              href="/login"
            >
              先登录
            </Link>
            再添加。
          </p>
        )}
      </div>
    </div>
  );
}

export default function ProvidersPage() {
  const router = useRouter();
  const { mutate: refresh } = useSWRConfig();
  const { data, error, isLoading, mutate } = useSWR(
    providerUrl,
    requestSettings<Provider[]>
  );
  const [view, setView] = useState<View>("list");
  const [deleting, setDeleting] = useState(false);
  const selected =
    typeof view === "object" && Array.isArray(data)
      ? data.find((p) => p.id === view.id)
      : undefined;

  function refreshChat() {
    refresh("/api/settings/models", undefined, { revalidate: true }).catch(() =>
      toast({
        type: "error",
        description: "已保存设置，请刷新聊天页面以更新模型列表。",
      })
    );
    router.refresh();
  }

  async function saveProvider(provider: Provider) {
    await mutate(
      (rows = []) => {
        if (rows.some((p) => p.id === provider.id)) {
          return rows.map((p) => (p.id === provider.id ? provider : p));
        }
        return [...rows, provider];
      },
      { revalidate: false }
    );
    setView({ id: provider.id, editing: false });
    refreshChat();
  }

  async function deleteProvider(id: string) {
    setDeleting(true);
    try {
      await requestSettings(`${providerUrl}/${id}`, "DELETE");
      await mutate((rows = []) => rows.filter((p) => p.id !== id), {
        revalidate: false,
      });
      refreshChat();
      toast({ type: "success", description: "已删除服务商及其模型。" });
    } catch (cause) {
      toast({
        type: "error",
        description: errorMessage(cause, "删除服务商失败，请刷新后重试。"),
      });
    } finally {
      setDeleting(false);
    }
  }

  if (isLoading && !data) {
    return (
      <p aria-live="polite" className="text-muted-foreground text-sm">
        正在读取模型服务…
      </p>
    );
  }

  if (!Array.isArray(data)) {
    return (
      <div className="space-y-4">
        <p className="text-sm" role="alert">
          {errorMessage(error, "暂时无法读取服务商列表，请检查网络后重试。")}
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

  if (
    view === "new" ||
    (selected && typeof view === "object" && view.editing)
  ) {
    return (
      <ProviderForm
        onCancel={() =>
          setView(selected ? { id: selected.id, editing: false } : "list")
        }
        onSaved={saveProvider}
        provider={selected}
      />
    );
  }
  if (selected) {
    return (
      <ProviderModels
        key={selected.id}
        onBack={() => setView("list")}
        onEdit={() => setView({ id: selected.id, editing: true })}
        onSaved={saveProvider}
        provider={selected}
      />
    );
  }

  const addButton = (
    <Button
      className={primaryStyle}
      disabled={deleting}
      onClick={() => setView("new")}
      type="button"
    >
      <Plus aria-hidden />
      添加服务商
    </Button>
  );

  if (!data.length) {
    return (
      <div className="space-y-6">
        <ConnectionGuide />
        {addButton}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-semibold text-lg">我的服务商</h2>
        {addButton}
      </div>
      <p className="text-muted-foreground text-sm leading-6">
        选择服务商管理连接和模型。服务商和模型都启用后，就可以在聊天中选择该模型。
      </p>
      <ul className="divide-y border-y">
        {data.map((provider) => {
          const enabled = provider.models.filter(
            (model) => model.isEnabled
          ).length;
          const status = provider.isEnabled
            ? provider.models.length
              ? `已启用 ${enabled} / ${provider.models.length} 个模型`
              : "待添加模型"
            : "服务商已停用";
          return (
            <li
              className="flex min-w-0 items-center gap-1 py-1"
              key={provider.id}
            >
              <button
                className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center justify-between gap-3 rounded-md p-3 text-left hover:bg-accent focus-visible:outline-2"
                disabled={deleting}
                onClick={() => setView({ id: provider.id, editing: false })}
                type="button"
              >
                <span className="grid min-w-0 gap-1">
                  <span className="truncate font-medium text-sm">
                    {provider.name}
                  </span>
                  <span className="text-muted-foreground text-xs leading-5">
                    {protocols[provider.format].label} · {status}
                  </span>
                </span>
                <ChevronRight
                  aria-hidden
                  className="size-4 shrink-0 text-muted-foreground"
                />
              </button>
              <DeleteButton
                description="这会删除本站保存的密钥和该服务商下的全部模型。如需撤销密钥，请前往服务商控制台。"
                disabled={deleting}
                onDelete={() => deleteProvider(provider.id)}
                title={`删除服务商「${provider.name}」`}
              />
            </li>
          );
        })}
      </ul>
    </div>
  );
}
