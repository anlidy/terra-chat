"use client";

import { formatDistanceToNow } from "date-fns";
import { zhCN } from "date-fns/locale/zh-CN";
import {
  AlertCircle,
  CheckCircle2,
  ChevronRight,
  FileSpreadsheet,
  FileText,
  LoaderCircle,
  MessageSquare,
  MoreHorizontal,
  Plus,
  Presentation,
  RefreshCw,
  Trash2,
  Upload,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { useRef, useState } from "react";
import useSWR, { useSWRConfig } from "swr";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import type { Chat, Project } from "@/lib/db/schema";
import {
  isTextFile,
  MAX_TEXT_BYTES,
  TEXT_MEDIA_TYPES,
} from "@/lib/rag/text-document";
import { fetcher } from "@/lib/utils";
import { PROJECTS_CACHE_KEY } from "./project-sidebar";
import { SidebarToggle } from "./sidebar-toggle";
import { toast } from "./toast";

type ProjectResource = {
  id: string;
  fileName: string;
  fileType: string;
  mimeType: string;
  fileSize: number;
  status: string;
  errorMessage: string | null;
  createdAt: Date | string;
  updatedAt: Date | string;
  progress: number | null;
};

type ProjectData = {
  project: Project;
  chats: Chat[];
  resources: ProjectResource[];
};

const ACCEPTED_DOCUMENTS = [
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  ...TEXT_MEDIA_TYPES,
  ".txt",
  ".md",
  ".markdown",
].join(",");

const UPLOAD_HINT =
  "64 KB 以内的 TXT 和 Markdown 在本站全文检索。较大的 TXT 需外部处理服务，PDF、DOCX、XLSX、PPTX 还需外部解析服务。";

function formatFileType(resource: ProjectResource) {
  return resource.fileType === "txt" &&
    /\.(md|markdown)$/i.test(resource.fileName)
    ? "Markdown"
    : resource.fileType.toUpperCase();
}

function isProcessing(status: string) {
  return ["queued", "parsing", "chunking", "embedding", "indexing"].includes(
    status
  );
}

function formatFileSize(size: number) {
  if (size === 0) {
    return "大小未知";
  }
  if (size < 1024 * 1024) {
    return `${Math.max(1, Math.round(size / 1024))} KB`;
  }
  return `${(size / 1024 / 1024).toFixed(1)} MB`;
}

function FileIcon({ type }: { type: string }) {
  if (type === "xlsx") {
    return <FileSpreadsheet className="size-4 text-emerald-600" />;
  }
  if (type === "pptx") {
    return <Presentation className="size-4 text-amber-600" />;
  }
  return <FileText className="size-4 text-teal-800 dark:text-teal-300" />;
}

function ResourceStatus({ resource }: { resource: ProjectResource }) {
  if (resource.status === "ready") {
    return (
      <Badge
        className="gap-1 border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-300"
        variant="outline"
      >
        <CheckCircle2 className="size-3" /> 可检索
      </Badge>
    );
  }
  if (["failed", "cancelled"].includes(resource.status)) {
    return (
      <Badge className="gap-1" variant="destructive">
        <AlertCircle className="size-3" />
        {resource.status === "cancelled" ? "已取消" : "处理失败"}
      </Badge>
    );
  }
  return (
    <Badge className="gap-1" variant="secondary">
      <LoaderCircle className="size-3 animate-spin motion-reduce:animate-none" />
      {resource.status === "queued" ? "排队中" : "处理中"}
    </Badge>
  );
}

export function ProjectWorkspace({
  projectId,
  initialData,
}: {
  projectId: string;
  initialData: ProjectData;
}) {
  const router = useRouter();
  const { data: session } = useSession();
  const guest = session?.user.type === "guest";
  const uploadHint = guest
    ? "访客最多保存 20 份 TXT 或 Markdown 资料，每份不超过 64 KB。"
    : UPLOAD_HINT;
  const { mutate: mutateGlobal } = useSWRConfig();
  const cacheKey = `/api/projects/${projectId}`;
  const { data = initialData, mutate } = useSWR<ProjectData>(
    cacheKey,
    fetcher,
    {
      fallbackData: initialData,
      refreshInterval: (currentData) =>
        currentData?.resources.some((resource) => isProcessing(resource.status))
          ? 2000
          : 0,
    }
  );
  const [activeTab, setActiveTab] = useState<"chats" | "knowledge">("chats");
  const [uploading, setUploading] = useState(false);
  const [renameOpen, setRenameOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [resourceToDelete, setResourceToDelete] = useState<{
    id: string;
    name: string;
  } | null>(null);
  const [projectName, setProjectName] = useState(data.project.name);
  const [savingName, setSavingName] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const createChat = async () => {
    const response = await fetch(`/api/projects/${projectId}/chats`, {
      method: "POST",
    });
    if (!response.ok) {
      toast({
        type: "error",
        description: "对话创建失败，请稍后重试。",
      });
      return;
    }
    const result = (await response.json()) as { chatId: string };
    await Promise.all([mutate(), mutateGlobal(PROJECTS_CACHE_KEY)]);
    router.push(`/chat/${result.chatId}`);
    router.refresh();
  };

  const uploadFiles = async (files: File[]) => {
    if (files.length === 0) {
      return;
    }
    setUploading(true);
    try {
      const results = await Promise.allSettled(
        files.map(async (file) => {
          const form = new FormData();
          form.append("file", file);
          form.append("projectId", projectId);
          if (isTextFile(file) && file.size <= MAX_TEXT_BYTES) {
            form.append("mode", "reader");
          }
          const response = await fetch("/api/files/upload", {
            method: "POST",
            body: form,
          });
          if (!response.ok) {
            const body = (await response.json().catch(() => ({}))) as {
              error?: string;
            };
            throw new Error(body.error ?? `「${file.name}」上传失败。`);
          }
        })
      );
      const failures = results.filter((result) => result.status === "rejected");
      await mutate();
      if (failures.length === 1 && failures[0].reason instanceof Error) {
        throw failures[0].reason;
      }
      if (failures.length > 0) {
        throw new Error(
          `有 ${failures.length} 份资料上传失败，请检查文件格式、大小和服务配置。`
        );
      }
      toast({
        type: "success",
        description: `已上传 ${files.length} 份资料。`,
      });
    } catch (error) {
      toast({
        type: "error",
        description:
          error instanceof Error ? error.message : "资料上传失败，请稍后重试。",
      });
    } finally {
      setUploading(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  };

  const renameProject = async () => {
    const name = projectName.trim();
    if (!name) {
      return;
    }
    setSavingName(true);
    try {
      const response = await fetch(cacheKey, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      if (!response.ok) {
        throw new Error("项目重命名失败，请稍后重试。");
      }
      await Promise.all([mutate(), mutateGlobal(PROJECTS_CACHE_KEY)]);
      setRenameOpen(false);
    } catch (error) {
      toast({
        type: "error",
        description:
          error instanceof Error
            ? error.message
            : "项目重命名失败，请稍后重试。",
      });
    } finally {
      setSavingName(false);
    }
  };

  const deleteProject = async () => {
    const response = await fetch(cacheKey, { method: "DELETE" });
    if (!response.ok) {
      toast({
        type: "error",
        description: "项目删除失败，请稍后重试。",
      });
      return;
    }
    await mutateGlobal(PROJECTS_CACHE_KEY);
    router.replace("/");
    router.refresh();
  };

  const deleteResource = async () => {
    if (!resourceToDelete) {
      return;
    }
    const response = await fetch(
      `/api/resources/${resourceToDelete.id}?collectionId=${data.project.collectionId}`,
      { method: "DELETE" }
    );
    if (!response.ok) {
      toast({
        type: "error",
        description: "资料删除失败，请稍后重试。",
      });
      return;
    }
    setResourceToDelete(null);
    await mutate();
  };

  const readyResources = data.resources.filter(
    (resource) => resource.status === "ready"
  );

  return (
    <div className="min-h-dvh bg-background">
      <header className="sticky top-0 z-10 border-b bg-background/95 backdrop-blur-sm">
        <div className="mx-auto flex min-h-14 max-w-6xl items-center gap-3 px-4 md:px-6">
          <SidebarToggle className="size-11 px-0 md:hidden" />
          <div className="min-w-0 flex-1">
            <h1 className="truncate font-semibold text-base">
              {data.project.name}
            </h1>
            <p className="text-muted-foreground text-xs">
              {data.chats.length} 段对话
              {" · "}
              {readyResources.length} 份可检索资料
            </p>
          </div>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                aria-label="项目操作"
                className="size-11 md:size-9"
                variant="ghost"
              >
                <MoreHorizontal className="size-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => setRenameOpen(true)}>
                重命名项目
              </DropdownMenuItem>
              <DropdownMenuItem
                className="text-destructive focus:text-destructive"
                onSelect={() => setDeleteOpen(true)}
              >
                删除项目
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        <nav
          aria-label="项目导航"
          className="mx-auto flex max-w-6xl gap-6 px-4 md:px-6"
        >
          {(["chats", "knowledge"] as const).map((tab) => (
            <button
              aria-current={activeTab === tab ? "page" : undefined}
              className="relative min-h-11 text-sm after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:scale-x-0 after:bg-current after:transition-transform aria-[current=page]:font-medium aria-[current=page]:text-teal-800 dark:aria-[current=page]:text-teal-300 aria-[current=page]:after:scale-x-100"
              key={tab}
              onClick={() => setActiveTab(tab)}
              type="button"
            >
              {tab === "chats" ? "项目对话" : "项目资料"}
            </button>
          ))}
        </nav>
      </header>

      <input
        accept={
          guest
            ? ".txt,.md,.markdown,text/plain,text/markdown"
            : ACCEPTED_DOCUMENTS
        }
        aria-label="选择项目资料"
        className="hidden"
        multiple
        onChange={(event) => uploadFiles(Array.from(event.target.files ?? []))}
        ref={fileInputRef}
        type="file"
      />

      <main className="mx-auto max-w-6xl px-4 py-6 md:px-6 md:py-8">
        {activeTab === "chats" ? (
          <div className="grid gap-8 xl:grid-cols-[minmax(0,1fr)_22rem]">
            <section aria-labelledby="recent-chats-heading">
              <div className="mb-4 flex items-center justify-between gap-4">
                <div>
                  <h2
                    className="font-semibold text-lg"
                    id="recent-chats-heading"
                  >
                    最近对话
                  </h2>
                  <p className="mt-1 text-muted-foreground text-sm">
                    项目内的对话都可以检索已处理的资料。
                  </p>
                </div>
                <Button
                  className="min-h-11 shrink-0 md:min-h-9"
                  onClick={createChat}
                >
                  <Plus className="size-4" /> 新对话
                </Button>
              </div>

              {data.chats.length === 0 ? (
                <div className="border-y py-12 text-center">
                  <MessageSquare className="mx-auto size-6 text-muted-foreground" />
                  <h3 className="mt-3 font-medium">这个项目还没有对话</h3>
                  <p className="mx-auto mt-1 max-w-md text-muted-foreground text-sm">
                    先上传资料，再针对内容提问，也可以直接开始对话。
                  </p>
                  <Button className="mt-5 min-h-11" onClick={createChat}>
                    开始第一次对话
                  </Button>
                </div>
              ) : (
                <div className="divide-y border-y">
                  {data.chats.map((chat) => (
                    <div
                      className="group flex min-h-16 items-center gap-1"
                      key={chat.id}
                    >
                      <Link
                        className="flex min-w-0 flex-1 items-center gap-3 px-1 py-3 hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        href={`/chat/${chat.id}`}
                      >
                        <MessageSquare className="size-4 shrink-0 text-muted-foreground" />
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-medium text-sm">
                            {chat.title === "New chat" ? "新对话" : chat.title}
                          </p>
                          <p className="mt-1 text-muted-foreground text-xs">
                            {formatDistanceToNow(new Date(chat.createdAt), {
                              addSuffix: true,
                              locale: zhCN,
                            })}
                          </p>
                        </div>
                        <ChevronRight className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none" />
                      </Link>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            aria-label={`「${chat.title === "New chat" ? "新对话" : chat.title}」的操作`}
                            className="size-11 md:size-9"
                            variant="ghost"
                          >
                            <MoreHorizontal className="size-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem
                            onSelect={async () => {
                              const response = await fetch(
                                `/api/chats/${chat.id}/project`,
                                {
                                  method: "PATCH",
                                  headers: {
                                    "Content-Type": "application/json",
                                  },
                                  body: JSON.stringify({ projectId: null }),
                                }
                              );
                              if (!response.ok) {
                                toast({
                                  type: "error",
                                  description: "移出项目失败，请稍后重试。",
                                });
                                return;
                              }
                              await Promise.all([
                                mutate(),
                                mutateGlobal(PROJECTS_CACHE_KEY),
                              ]);
                            }}
                          >
                            移出项目
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <aside
              aria-labelledby="knowledge-summary-heading"
              className="xl:border-l xl:pl-8"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2
                    className="font-semibold text-base"
                    id="knowledge-summary-heading"
                  >
                    项目资料
                  </h2>
                  <p className="mt-1 text-muted-foreground text-xs">
                    共 {data.resources.length} 份，{readyResources.length}{" "}
                    份可检索
                  </p>
                </div>
                <Button
                  className="min-h-11 md:min-h-9"
                  disabled={uploading}
                  onClick={() => fileInputRef.current?.click()}
                  size="sm"
                  variant="outline"
                >
                  <Upload className="size-4" />
                  {uploading ? "正在上传…" : "上传资料"}
                </Button>
              </div>
              <p className="mt-3 text-muted-foreground text-xs leading-relaxed">
                {uploadHint}
              </p>
              <div className="mt-4 divide-y border-y">
                {data.resources.slice(0, 6).map((resource) => (
                  <div
                    className="flex min-h-14 items-center gap-3 py-2"
                    key={resource.id}
                  >
                    <FileIcon type={resource.fileType} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm">{resource.fileName}</p>
                      <p className="mt-0.5 text-muted-foreground text-xs">
                        {formatFileSize(resource.fileSize)}
                      </p>
                    </div>
                    <ResourceStatus resource={resource} />
                  </div>
                ))}
                {data.resources.length === 0 && (
                  <button
                    className="min-h-20 w-full text-left text-muted-foreground text-sm hover:text-foreground"
                    onClick={() => fileInputRef.current?.click()}
                    type="button"
                  >
                    还没有资料，点击选择文件。
                  </button>
                )}
              </div>
              {data.resources.length > 6 && (
                <Button
                  className="mt-2 px-0"
                  onClick={() => setActiveTab("knowledge")}
                  variant="link"
                >
                  查看全部资料
                </Button>
              )}
            </aside>
          </div>
        ) : (
          <section aria-labelledby="knowledge-heading">
            <div className="mb-5 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <h2 className="font-semibold text-lg" id="knowledge-heading">
                  项目资料
                </h2>
                <p className="mt-1 max-w-2xl text-muted-foreground text-sm">
                  {uploadHint}
                  {!guest &&
                    "单个文件最大 20 MB，Markdown 请控制在 64 KB 以内。"}
                </p>
              </div>
              <Button
                className="min-h-11 shrink-0"
                disabled={uploading}
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload className="size-4" />
                {uploading ? "正在上传…" : "上传资料"}
              </Button>
            </div>

            {data.resources.length === 0 ? (
              <div className="border-y py-14 text-center">
                <FileText className="mx-auto size-7 text-muted-foreground" />
                <h3 className="mt-3 font-medium">这个项目还没有资料</h3>
                <p className="mx-auto mt-1 max-w-md text-muted-foreground text-sm">
                  上传一次，项目中的所有对话都能检索这些资料。
                </p>
                <Button
                  className="mt-5 min-h-11"
                  onClick={() => fileInputRef.current?.click()}
                >
                  选择文件
                </Button>
              </div>
            ) : (
              <div className="divide-y border-y">
                {data.resources.map((resource) => (
                  <div
                    className="grid min-h-16 items-center gap-3 py-3 sm:grid-cols-[minmax(0,1fr)_8rem_8rem_6rem]"
                    key={resource.id}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <FileIcon type={resource.fileType} />
                      <div className="min-w-0">
                        <p className="truncate font-medium text-sm">
                          {resource.fileName}
                        </p>
                        <p className="mt-0.5 text-muted-foreground text-xs sm:hidden">
                          {formatFileSize(resource.fileSize)} ·{" "}
                          {formatFileType(resource)}
                        </p>
                      </div>
                    </div>
                    <p className="hidden text-muted-foreground text-sm sm:block">
                      {formatFileType(resource)} ·{" "}
                      {formatFileSize(resource.fileSize)}
                    </p>
                    <div>
                      <ResourceStatus resource={resource} />
                      {isProcessing(resource.status) && (
                        <Progress
                          className="mt-2 h-1"
                          value={resource.progress ?? 0}
                        />
                      )}
                    </div>
                    <div className="flex min-h-11 items-center justify-end gap-1">
                      {resource.status === "failed" && (
                        <Button
                          aria-label={`重新处理「${resource.fileName}」`}
                          className="size-11 sm:size-9"
                          onClick={async () => {
                            const response = await fetch(
                              `/api/resources/${resource.id}/retry`,
                              { method: "POST" }
                            );
                            if (response.ok) {
                              await mutate();
                            } else {
                              toast({
                                type: "error",
                                description: "暂时无法重新处理，请稍后重试。",
                              });
                            }
                          }}
                          variant="ghost"
                        >
                          <RefreshCw className="size-4" />
                        </Button>
                      )}
                      <Button
                        aria-label={`删除「${resource.fileName}」`}
                        className="size-11 text-muted-foreground hover:text-destructive sm:size-9"
                        onClick={() =>
                          setResourceToDelete({
                            id: resource.id,
                            name: resource.fileName,
                          })
                        }
                        variant="ghost"
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    </div>
                    {resource.status === "failed" && resource.errorMessage && (
                      <p className="text-destructive text-xs sm:col-span-4">
                        {resource.errorMessage} 请重试或从项目中删除这份资料。
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        )}
      </main>

      <Dialog onOpenChange={setRenameOpen} open={renameOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>重命名项目</DialogTitle>
            <DialogDescription>
              输入新的项目名称，最多 120 个字符。
            </DialogDescription>
          </DialogHeader>
          <Input
            aria-label="项目名称"
            maxLength={120}
            onChange={(event) => setProjectName(event.target.value)}
            value={projectName}
          />
          <DialogFooter>
            <Button onClick={() => setRenameOpen(false)} variant="outline">
              取消
            </Button>
            <Button
              disabled={!projectName.trim() || savingName}
              onClick={renameProject}
            >
              {savingName ? "正在保存…" : "保存"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog onOpenChange={setDeleteOpen} open={deleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              删除项目「{data.project.name}」？
            </AlertDialogTitle>
            <AlertDialogDescription>
              项目中的对话会移回历史对话。仅在此项目中使用的资料会永久删除。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={deleteProject}
            >
              删除项目
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        onOpenChange={(open) => !open && setResourceToDelete(null)}
        open={resourceToDelete !== null}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              删除「{resourceToDelete?.name}」？
            </AlertDialogTitle>
            <AlertDialogDescription>
              项目中的对话将不再检索这份资料。其他项目或对话中单独添加的同一文件会保留。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={deleteResource}
            >
              删除资料
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
