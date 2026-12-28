"use client";

import { Files, FileText, Trash2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import useSWR from "swr";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import type { listChatResources } from "@/lib/db/queries";
import { fetcher } from "@/lib/utils";

type Resource = Awaited<ReturnType<typeof listChatResources>>[number];

export function ChatResources({
  chatId,
  projectId,
  onRemove,
}: {
  chatId: string;
  projectId?: string;
  onRemove: (resourceId: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  const { data, error, mutate } = useSWR<Resource[]>(
    open ? `/api/chats/${chatId}/resources` : null,
    fetcher,
    { dedupingInterval: 0 }
  );

  async function remove(file: Resource) {
    if (!file.isAttachment || removing) {
      return;
    }
    setRemoving(true);
    try {
      const response = await fetch(
        `/api/resources/${file.id}?collectionId=${file.collectionId}`,
        { method: "DELETE" }
      );
      if (!response.ok) {
        throw new Error("Unable to unlink the attachment");
      }
      onRemove(file.id);
      setPending(null);
      await mutate();
      toast.success("已从当前对话移除");
    } catch {
      toast.error("未能移除资料，请刷新后重试。");
    } finally {
      setRemoving(false);
    }
  }

  return (
    <Dialog
      onOpenChange={(next) => {
        setOpen(next);
        setPending(null);
      }}
      open={open}
    >
      <DialogTrigger asChild>
        <Button
          aria-label="管理对话资料"
          className="min-h-11 gap-2 px-3 text-sm"
          type="button"
          variant="ghost"
        >
          <Files className="size-4" />
          <span className="hidden sm:inline">对话资料</span>
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] w-[calc(100%-2rem)] grid-cols-[minmax(0,1fr)] overflow-y-auto rounded-2xl">
        <DialogHeader className="pr-5 text-left">
          <DialogTitle>对话资料</DialogTitle>
          <DialogDescription>
            这里列出当前对话可检索的文件。移除附件后，已发送的消息和摘录仍会保留。
          </DialogDescription>
        </DialogHeader>
        {error ? (
          <div role="alert">
            读取失败。
            <Button onClick={() => mutate()} type="button" variant="outline">
              重试
            </Button>
          </div>
        ) : data ? (
          data.length ? (
            <ul className="divide-y">
              {data.map((file) => (
                <li className="py-2 text-sm" key={file.collectionId + file.id}>
                  <div className="flex items-center gap-3">
                    <FileText className="size-5 shrink-0 text-teal-800 dark:text-teal-300" />
                    <div className="min-w-0 flex-1">
                      <p className="break-all font-medium">{file.fileName}</p>
                      <p className="text-muted-foreground text-xs leading-6">
                        {file.isAttachment ? "对话附件" : "项目共享"} ·{" "}
                        {file.status === "ready"
                          ? "可检索"
                          : file.status === "failed" ||
                              file.status === "cancelled"
                            ? "不可用"
                            : "处理中"}
                      </p>
                    </div>
                    {file.status === "ready" && (
                      <Button
                        asChild
                        className="min-h-11 px-1.5"
                        variant="ghost"
                      >
                        <a
                          href={`/api/resources/${file.id}/content`}
                          rel="noopener noreferrer"
                          target="_blank"
                        >
                          打开
                        </a>
                      </Button>
                    )}
                    {file.isAttachment ? (
                      <Button
                        aria-label={`移除 ${file.fileName}`}
                        className="size-11 shrink-0"
                        disabled={removing}
                        onClick={() => setPending(file.id)}
                        type="button"
                        variant="ghost"
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    ) : (
                      projectId && (
                        <Button
                          asChild
                          className="min-h-11 px-1.5"
                          variant="ghost"
                        >
                          <Link href={`/projects/${projectId}`}>管理</Link>
                        </Button>
                      )
                    )}
                  </div>
                  {file.isAttachment && pending === file.id && (
                    <div className="mt-2 rounded-lg bg-muted p-3">
                      <p>
                        确认移除这个附件吗？其他对话和项目中使用的同一份资料会保留。
                      </p>
                      <div className="mt-2 flex justify-end gap-2">
                        <Button
                          disabled={removing}
                          onClick={() => setPending(null)}
                          type="button"
                          variant="ghost"
                        >
                          取消
                        </Button>
                        <Button
                          disabled={removing}
                          onClick={() => remove(file)}
                          type="button"
                          variant="destructive"
                        >
                          {removing ? "移除中…" : "确认移除"}
                        </Button>
                      </div>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="py-4 text-muted-foreground text-sm">
              还没有添加文件。可以在对话输入框中上传。
            </p>
          )
        ) : (
          <output className="text-muted-foreground text-sm">正在读取…</output>
        )}
      </DialogContent>
    </Dialog>
  );
}
