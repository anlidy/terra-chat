"use client";

import { Github, SlidersHorizontal } from "lucide-react";
import Link from "next/link";
import { ChatResources } from "./chat-resources";
import { SidebarToggle } from "./sidebar-toggle";
import { TerraMark } from "./terra-mark";
import { useSidebar } from "./ui/sidebar";

export function ChatHeader({
  isReadonly,
  chatId,
  onRemove,
  showResources,
  project,
  readyResourceCount = 0,
}: {
  chatId: string;
  onRemove: (id: string) => void;
  showResources: boolean;
  isReadonly: boolean;
  project?: { id: string; name: string } | null;
  readyResourceCount?: number;
}) {
  const { open } = useSidebar();
  return (
    <header className="flex min-h-14 shrink-0 items-center gap-1 bg-background px-3 pt-1 md:px-6 md:pt-2">
      <SidebarToggle className="size-11 border-0 bg-transparent px-0 shadow-none md:hidden" />
      <div className="min-w-0 flex-1">
        {project ? (
          <Link
            className="block max-w-fit truncate rounded-md px-2 py-1 hover:bg-muted"
            href={`/projects/${project.id}`}
          >
            <span className="block truncate font-medium text-sm">
              {project.name}
            </span>
            <span className="block text-muted-foreground text-xs">
              {readyResourceCount} 份可检索资料
            </span>
          </Link>
        ) : (
          <Link
            className={`flex w-fit items-center gap-1.5 font-semibold text-base tracking-tight ${open ? "md:hidden" : ""}`}
            href="/"
          >
            <TerraMark className="hidden size-6 text-teal-800 sm:block dark:text-teal-300" />
            Terra Chat
          </Link>
        )}
      </div>
      {showResources && !isReadonly && (
        <ChatResources
          chatId={chatId}
          onRemove={onRemove}
          projectId={project?.id}
        />
      )}
      {isReadonly ? (
        <span className="text-muted-foreground text-sm">只读对话</span>
      ) : (
        <Link
          className="flex min-h-11 items-center gap-2 rounded-lg px-3 text-sm transition-colors hover:bg-muted"
          href="/settings/providers"
        >
          <SlidersHorizontal className="size-4" strokeWidth={1.7} />
          <span className={showResources ? "sr-only sm:not-sr-only" : ""}>
            连接模型
          </span>
        </Link>
      )}
      <a
        aria-label="在 GitHub 查看源码"
        className="flex size-11 items-center justify-center rounded-lg hover:bg-muted"
        href="https://github.com/anlidy/terra-chat"
        rel="noopener noreferrer"
        target="_blank"
        title="GitHub"
      >
        <Github className="size-[18px]" strokeWidth={1.7} />
      </a>
    </header>
  );
}
