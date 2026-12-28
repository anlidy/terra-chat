"use client";

import { ArrowLeft } from "lucide-react";
import { type FormEvent, useState } from "react";
import { toast } from "@/components/toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  errorMessage,
  primaryStyle,
  requestSettings,
  selectStyle,
} from "../settings-client";
import {
  type Connection,
  type Provider,
  protocols,
  providerUrl,
} from "./provider";

function addressError(value: string) {
  try {
    const url = new URL(value);
    const local =
      process.env.NODE_ENV === "development" &&
      ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    if (url.protocol !== "https:" && !(local && url.protocol === "http:")) {
      return "请填写服务商提供的公网 HTTPS 接口地址。";
    }
    if (url.username || url.password || url.search || url.hash) {
      return "请只填写基础地址，移除账号、密码和查询参数。";
    }
    if (/\/(?:messages|responses|chat\/completions)\/?$/iu.test(url.pathname)) {
      return "请移除地址末尾的调用路径，系统会根据接口协议自动补全。";
    }
  } catch {
    return "请填写完整的接口基础地址，例如 https://api.example.com/v1。";
  }
  return null;
}

export function ProviderForm({
  provider,
  onCancel,
  onSaved,
}: {
  provider?: Provider;
  onCancel: () => void;
  onSaved: (saved: Provider) => Promise<void>;
}) {
  const [format, setFormat] = useState<Connection["format"]>(
    provider?.format ?? "openai"
  );
  const [baseUrl, setBaseUrl] = useState(provider?.baseUrl ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const protocol = protocols[format];
  const needsKey = !provider || provider.baseUrl !== baseUrl.trim();

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) {
      return;
    }
    const form = new FormData(event.currentTarget);
    const name = String(form.get("name") ?? "").trim();
    const apiKey = String(form.get("apiKey") ?? "").trim();
    const invalidAddress = addressError(baseUrl.trim());
    if (!name) {
      setError("请给这个服务商取一个方便识别的名称。");
      return;
    }
    if (invalidAddress) {
      setError(invalidAddress);
      return;
    }
    if (needsKey && !apiKey) {
      setError(
        provider
          ? "接口地址已更改，请输入该地址对应的密钥。"
          : "请填写服务商提供的 API 密钥。"
      );
      return;
    }
    if (apiKey.length > 4096) {
      setError("密钥长度超过限制，请检查是否粘贴了其他内容。");
      return;
    }

    setSaving(true);
    setError("");
    try {
      const saved = await requestSettings<Connection>(
        provider ? `${providerUrl}/${provider.id}` : providerUrl,
        provider ? "PATCH" : "POST",
        { name, format, baseUrl: baseUrl.trim(), ...(apiKey && { apiKey }) }
      );
      await onSaved({ ...saved, models: provider?.models ?? [] });
      toast({
        type: "success",
        description: provider
          ? "已更新连接信息。"
          : "已保存服务商，请继续添加模型。",
      });
    } catch (cause) {
      setError(
        errorMessage(cause, "未能保存服务商。请检查接口地址和密钥后重试。")
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-5">
      <button
        className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-md text-muted-foreground text-sm hover:text-foreground"
        disabled={saving}
        onClick={onCancel}
        type="button"
      >
        <ArrowLeft aria-hidden className="size-4" />
        {provider ? "返回模型列表" : "返回服务商列表"}
      </button>
      <div>
        <h2 className="font-semibold text-lg">
          {provider ? "编辑连接信息" : "添加服务商"}
        </h2>
        <p className="mt-2 text-muted-foreground text-sm leading-6">
          请核对接口地址。调用时，密钥、对话及相关资料片段会发送到该地址，费用由服务商按你的账户计收。
        </p>
      </div>
      <form
        className="space-y-5"
        method="post"
        noValidate
        onChange={() => setError("")}
        onSubmit={save}
      >
        <fieldset className="grid min-w-0 gap-5" disabled={saving}>
          <div className="grid min-w-0 gap-2">
            <label className="font-medium text-sm" htmlFor="provider-name">
              服务商名称
            </label>
            <Input
              className="h-11"
              defaultValue={provider?.name}
              id="provider-name"
              maxLength={100}
              name="name"
              placeholder="自定义名称，方便在聊天中识别"
              required
            />
          </div>
          <div className="grid min-w-0 gap-2">
            <label className="font-medium text-sm" htmlFor="format">
              接口协议
            </label>
            <select
              className={selectStyle}
              id="format"
              onChange={(event) =>
                setFormat(event.target.value as Connection["format"])
              }
              value={format}
            >
              {Object.entries(protocols).map(([id, value]) => (
                <option key={id} value={id}>
                  {value.label}
                </option>
              ))}
            </select>
          </div>
          <div className="grid min-w-0 gap-2">
            <label className="font-medium text-sm" htmlFor="base-url">
              接口基础地址（Base URL）
            </label>
            <Input
              aria-describedby="address-hint"
              autoCapitalize="none"
              autoComplete="off"
              className="h-11"
              id="base-url"
              maxLength={2048}
              onChange={(event) => setBaseUrl(event.target.value)}
              placeholder={protocol.example}
              required
              spellCheck={false}
              type="url"
              value={baseUrl}
            />
            <p
              className="text-muted-foreground text-xs leading-5"
              id="address-hint"
            >
              选择支持 <code className="font-mono">{protocol.path}</code>{" "}
              的服务。填写基础地址即可，系统会自动追加这一段路径。
            </p>
          </div>
          <div className="grid min-w-0 gap-2">
            <label className="font-medium text-sm" htmlFor="api-key">
              API 密钥
            </label>
            <Input
              aria-describedby="key-hint"
              autoCapitalize="none"
              autoComplete="new-password"
              className="h-11"
              id="api-key"
              key={baseUrl.trim()}
              name="apiKey"
              placeholder={
                needsKey ? "粘贴服务商提供的 API Key" : "留空保留原密钥"
              }
              required={needsKey}
              spellCheck={false}
              type="password"
            />
            <p
              className="text-muted-foreground text-xs leading-5"
              id="key-hint"
            >
              {provider && needsKey
                ? "接口地址已更改，请重新输入密钥。"
                : "密钥会在服务器上加密保存。保存配置不会发起模型调用。"}
            </p>
          </div>
        </fieldset>
        {error && (
          <p className="text-red-700 text-sm dark:text-red-400" role="alert">
            {error}
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-3">
          <Button
            className="min-h-11"
            disabled={saving}
            onClick={onCancel}
            type="button"
            variant="outline"
          >
            取消
          </Button>
          <Button className={primaryStyle} disabled={saving} type="submit">
            {saving ? "正在保存…" : provider ? "保存更改" : "保存并添加模型"}
          </Button>
        </div>
      </form>
    </div>
  );
}
