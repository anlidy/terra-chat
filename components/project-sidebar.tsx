"use client";

import {
  ChevronDown,
  ChevronRight,
  Folder,
  MessageSquare,
  Plus,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import type { User } from "next-auth";
import { useEffect, useState } from "react";
import useSWR from "swr";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  SidebarGroup,
  SidebarGroupAction,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar";
import type { Chat, Project } from "@/lib/db/schema";
import { fetcher } from "@/lib/utils";
import { toast } from "./toast";

type ProjectSummary = Project & {
  chatCount: number;
  readyResourceCount: number;
  recentChats: Chat[];
};

type ProjectsResponse = { projects: ProjectSummary[] };

export const PROJECTS_CACHE_KEY = "/api/projects";

export function ProjectSidebar({ user }: { user: User | undefined }) {
  const pathname = usePathname();
  const router = useRouter();
  const { setOpenMobile } = useSidebar();
  const { data, isLoading, mutate } = useSWR<ProjectsResponse>(
    user ? PROJECTS_CACHE_KEY : null,
    fetcher
  );
  const [openProjects, setOpenProjects] = useState<Set<string>>(new Set());
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState("");
  const [creating, setCreating] = useState(false);

  const activeChatId = pathname.startsWith("/chat/")
    ? pathname.split("/")[2]
    : null;
  const activeProjectId = pathname.startsWith("/projects/")
    ? pathname.split("/")[2]
    : data?.projects.find((project) =>
        project.recentChats.some((chat) => chat.id === activeChatId)
      )?.id;

  useEffect(() => {
    if (!activeProjectId) {
      return;
    }
    setOpenProjects((current) => {
      if (current.has(activeProjectId)) {
        return current;
      }
      return new Set([...current, activeProjectId]);
    });
  }, [activeProjectId]);

  const createProject = async () => {
    const trimmedName = name.trim();
    if (!trimmedName) {
      return;
    }
    setCreating(true);
    try {
      const response = await fetch("/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: trimmedName }),
      });
      if (!response.ok) {
        throw new Error("项目创建失败，请稍后重试。");
      }
      const result = (await response.json()) as { project: Project };
      await mutate();
      setName("");
      setCreateOpen(false);
      setOpenMobile(false);
      router.push(`/projects/${result.project.id}`);
      router.refresh();
    } catch (error) {
      toast({
        type: "error",
        description:
          error instanceof Error ? error.message : "项目创建失败，请稍后重试。",
      });
    } finally {
      setCreating(false);
    }
  };

  if (!user) {
    return null;
  }

  return (
    <>
      <SidebarGroup className="px-2 py-1">
        <SidebarGroupLabel>项目</SidebarGroupLabel>
        <SidebarGroupAction
          aria-label="新建项目"
          className="after:-inset-3"
          onClick={() => setCreateOpen(true)}
          title="新建项目"
        >
          <Plus />
        </SidebarGroupAction>
        <SidebarGroupContent>
          <SidebarMenu>
            {isLoading && (
              <div className="space-y-1 px-2 py-1">
                <span className="sr-only">正在加载项目…</span>
                <div className="h-7 animate-pulse rounded-md bg-sidebar-accent" />
                <div className="h-7 animate-pulse rounded-md bg-sidebar-accent/70" />
              </div>
            )}

            {!isLoading && data?.projects.length === 0 && (
              <button
                className="min-h-11 w-full rounded-md px-2 text-left text-sidebar-foreground/60 text-xs hover:bg-sidebar-accent hover:text-sidebar-foreground"
                onClick={() => setCreateOpen(true)}
                type="button"
              >
                创建项目，让多段对话共用资料。
              </button>
            )}

            {data?.projects.map((project) => {
              const isOpen = openProjects.has(project.id);
              const isActive = activeProjectId === project.id;
              return (
                <SidebarMenuItem key={project.id}>
                  <div className="flex items-center">
                    <button
                      aria-expanded={isOpen}
                      aria-label={`${isOpen ? "收起" : "展开"} ${project.name}`}
                      className="relative flex size-8 shrink-0 items-center justify-center rounded-md text-sidebar-foreground/60 after:absolute after:-inset-y-1 after:-right-1 hover:bg-sidebar-accent hover:text-sidebar-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring md:size-7"
                      onClick={() =>
                        setOpenProjects((current) => {
                          const next = new Set(current);
                          if (next.has(project.id)) {
                            next.delete(project.id);
                          } else {
                            next.add(project.id);
                          }
                          return next;
                        })
                      }
                      type="button"
                    >
                      {isOpen ? (
                        <ChevronDown className="size-3.5" />
                      ) : (
                        <ChevronRight className="size-3.5" />
                      )}
                    </button>
                    <SidebarMenuButton
                      asChild
                      className="min-h-11 flex-1 px-1 md:min-h-8"
                      isActive={isActive}
                    >
                      <Link
                        href={`/projects/${project.id}`}
                        onClick={() => setOpenMobile(false)}
                      >
                        <Folder />
                        <span>{project.name}</span>
                      </Link>
                    </SidebarMenuButton>
                  </div>

                  {isOpen && (
                    <ul className="ml-7 flex min-w-0 flex-col gap-0.5 border-sidebar-border border-l pl-2">
                      {project.recentChats.map((chat) => (
                        <li key={chat.id}>
                          <Link
                            aria-current={
                              chat.id === activeChatId ? "page" : undefined
                            }
                            className="flex min-h-11 items-center gap-2 rounded-md px-2 text-sidebar-foreground/70 text-xs hover:bg-sidebar-accent hover:text-sidebar-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring data-[active=true]:bg-sidebar-accent data-[active=true]:font-medium data-[active=true]:text-sidebar-accent-foreground md:min-h-7"
                            data-active={chat.id === activeChatId}
                            href={`/chat/${chat.id}`}
                            onClick={() => setOpenMobile(false)}
                          >
                            <MessageSquare className="size-3.5 shrink-0" />
                            <span className="truncate">
                              {chat.title === "New chat"
                                ? "新对话"
                                : chat.title}
                            </span>
                          </Link>
                        </li>
                      ))}
                      <li>
                        <button
                          className="flex min-h-11 w-full items-center gap-2 rounded-md px-2 text-sidebar-foreground/60 text-xs hover:bg-sidebar-accent hover:text-sidebar-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring md:min-h-7"
                          onClick={async () => {
                            const response = await fetch(
                              `/api/projects/${project.id}/chats`,
                              { method: "POST" }
                            );
                            if (!response.ok) {
                              toast({
                                type: "error",
                                description: "对话创建失败，请稍后重试。",
                              });
                              return;
                            }
                            const result = (await response.json()) as {
                              chatId: string;
                            };
                            await mutate();
                            setOpenMobile(false);
                            router.push(`/chat/${result.chatId}`);
                            router.refresh();
                          }}
                          type="button"
                        >
                          <Plus className="size-3.5" />
                          新建项目对话
                        </button>
                      </li>
                    </ul>
                  )}
                </SidebarMenuItem>
              );
            })}
          </SidebarMenu>
        </SidebarGroupContent>
      </SidebarGroup>

      <Dialog onOpenChange={setCreateOpen} open={createOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>新建项目</DialogTitle>
            <DialogDescription>
              项目中的每段对话都能检索你上传的项目资料。
            </DialogDescription>
          </DialogHeader>
          <Input
            aria-label="项目名称"
            autoFocus
            maxLength={120}
            onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => {
              if (
                event.key === "Enter" &&
                !event.nativeEvent.isComposing &&
                !creating
              ) {
                event.preventDefault();
                createProject();
              }
            }}
            placeholder="项目名称"
            value={name}
          />
          <DialogFooter>
            <Button onClick={() => setCreateOpen(false)} variant="outline">
              取消
            </Button>
            <Button disabled={!name.trim() || creating} onClick={createProject}>
              {creating ? "正在创建…" : "创建项目"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
