import { ArrowLeft, Plus } from "lucide-react";
import { type FormEvent, useState } from "react";
import { toast } from "@/components/toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  errorMessage,
  primaryStyle,
  requestSettings,
} from "../settings-client";
import { DeleteButton } from "./delete-button";
import {
  type Connection,
  type Model,
  type Provider,
  protocols,
  providerUrl,
} from "./provider";

export function ProviderModels({
  provider,
  onBack,
  onEdit,
  onSaved,
}: {
  provider: Provider;
  onBack: () => void;
  onEdit: () => void;
  onSaved: (saved: Provider) => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState("");
  const url = `${providerUrl}/${provider.id}`;
  const modelsUrl = `${url}/models`;
  const { models, isEnabled } = provider;

  async function update(action: () => Promise<Provider>, message: string) {
    if (busy) {
      return;
    }
    setBusy(true);
    try {
      await onSaved(await action());
      toast({ type: "success", description: message });
    } catch (cause) {
      toast({
        type: "error",
        description: errorMessage(cause, "未能更新设置，请检查网络后重试。"),
      });
    } finally {
      setBusy(false);
    }
  }

  function toggleProvider() {
    return update(
      async () => {
        const saved = await requestSettings<Connection>(url, "PATCH", {
          isEnabled: !isEnabled,
        });
        return { ...saved, models };
      },
      isEnabled ? "已停用服务商，聊天中将隐藏其所有模型。" : "已启用服务商。"
    );
  }

  async function addModel(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) {
      return;
    }
    const form = event.currentTarget;
    const fields = new FormData(form);
    const modelId = String(fields.get("modelId") ?? "").trim();
    const displayName =
      String(fields.get("displayName") ?? "").trim() || modelId;
    if (!modelId) {
      setFormError("请从服务商控制台复制模型 ID。");
      return;
    }
    if (models.some((item) => item.modelId === modelId)) {
      setFormError("这个模型已经在列表中，可以直接启用。");
      return;
    }
    setFormError("");
    setBusy(true);
    try {
      const model = await requestSettings<Model>(modelsUrl, "POST", {
        modelId,
        displayName,
      });
      await onSaved({ ...provider, models: [...models, model] });
      form.reset();
      toast({
        type: "success",
        description:
          isEnabled && model.isEnabled
            ? "已添加模型，返回聊天即可选择。"
            : "已添加模型，请先启用服务商和模型。",
      });
    } catch (cause) {
      setFormError(errorMessage(cause, "添加模型失败，请检查模型 ID 后重试。"));
    } finally {
      setBusy(false);
    }
  }

  function changeModel(model: Model, remove = false) {
    const path = `${modelsUrl}?modelId=${encodeURIComponent(model.id)}`;
    if (remove) {
      return update(async () => {
        await requestSettings(path, "DELETE");
        return { ...provider, models: models.filter((m) => m.id !== model.id) };
      }, "已删除模型。");
    }

    return update(
      async () => {
        const saved = await requestSettings<Model>(path, "PATCH", {
          isEnabled: !model.isEnabled,
        });
        return {
          ...provider,
          models: models.map((m) => (m.id === model.id ? saved : m)),
        };
      },
      model.isEnabled ? "已停用模型。" : "已启用模型。"
    );
  }

  return (
    <div className="space-y-6">
      <button
        className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-md text-muted-foreground text-sm hover:text-foreground"
        disabled={busy}
        onClick={onBack}
        type="button"
      >
        <ArrowLeft aria-hidden className="size-4" />
        返回服务商列表
      </button>
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="font-semibold text-lg [overflow-wrap:anywhere]">
              {provider.name}
            </h2>
            <p className="mt-1 text-muted-foreground text-sm">
              {protocols[provider.format].label} ·{" "}
              {isEnabled ? "已启用" : "已停用"}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              className="min-h-11"
              disabled={busy}
              onClick={onEdit}
              type="button"
              variant="outline"
            >
              编辑连接
            </Button>
            <Button
              className={isEnabled ? "min-h-11" : primaryStyle}
              disabled={busy}
              onClick={toggleProvider}
              type="button"
              variant={isEnabled ? "ghost" : "default"}
            >
              {isEnabled ? "停用服务商" : "启用服务商"}
            </Button>
          </div>
        </div>
        {!isEnabled && (
          <p className="text-muted-foreground text-sm leading-6">
            服务商已停用。重新启用后，已勾选的模型才会出现在聊天中。
          </p>
        )}
      </div>

      {!!models.length && (
        <section className="space-y-3">
          <h3 className="font-medium text-base">模型列表</h3>
          <p className="text-muted-foreground text-sm">
            勾选要启用的模型，返回聊天后在输入框下方选择。
          </p>
          <ul className="divide-y border-y">
            {models.map((model) => (
              <li className="flex items-center gap-2 py-2" key={model.id}>
                <label
                  className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-3"
                  htmlFor={model.id}
                >
                  <input
                    checked={model.isEnabled}
                    className="size-4 shrink-0 accent-teal-800 dark:accent-teal-300"
                    disabled={busy}
                    id={model.id}
                    onChange={() => changeModel(model)}
                    type="checkbox"
                  />
                  <span className="min-w-0 text-sm [overflow-wrap:anywhere]">
                    <span className="font-medium">{model.displayName}</span>
                    {model.modelId !== model.displayName && (
                      <span className="mt-1 block font-mono text-muted-foreground text-xs">
                        {model.modelId}
                      </span>
                    )}
                  </span>
                </label>
                <DeleteButton
                  description="删除后，这个模型会从聊天列表移除。以后可以用模型 ID 重新添加。"
                  disabled={busy}
                  onDelete={() => changeModel(model, true)}
                  title={`删除模型「${model.displayName}」`}
                />
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className="space-y-4">
        <div>
          <h3 className="font-medium text-base">
            {models.length ? "添加模型" : "添加第一个模型"}
          </h3>
          <p className="mt-2 text-muted-foreground text-sm leading-6">
            复制服务商提供的模型
            ID。新模型默认启用，首次发送消息时才会调用接口。
          </p>
        </div>
        <form
          className="space-y-4"
          noValidate
          onChange={() => setFormError("")}
          onSubmit={addModel}
        >
          <fieldset
            className="grid min-w-0 gap-4 sm:grid-cols-2"
            disabled={busy}
          >
            <div className="grid min-w-0 gap-2">
              <label className="font-medium text-sm" htmlFor="model-id">
                模型 ID
              </label>
              <Input
                autoCapitalize="none"
                autoComplete="off"
                className="h-11"
                id="model-id"
                maxLength={200}
                name="modelId"
                placeholder="与服务商控制台一致"
                required
                spellCheck={false}
              />
            </div>
            <div className="grid min-w-0 gap-2">
              <label className="font-medium text-sm" htmlFor="model-name">
                显示名称（选填）
              </label>
              <Input
                className="h-11"
                id="model-name"
                maxLength={200}
                name="displayName"
                placeholder="留空使用模型 ID"
              />
            </div>
          </fieldset>
          {formError && (
            <p className="text-red-700 text-sm dark:text-red-400" role="alert">
              {formError}
            </p>
          )}
          <Button className={primaryStyle} disabled={busy} type="submit">
            <Plus aria-hidden />
            添加模型
          </Button>
        </form>
      </section>
    </div>
  );
}
