import { FolderInput } from "lucide-react";
import Link from "next/link";
import { memo, useState } from "react";
import useSWR from "swr";
import type { Chat, Project } from "@/lib/db/schema";
import { fetcher } from "@/lib/utils";
import { MoreHorizontalIcon, PencilEditIcon, TrashIcon } from "./icons";
import { toast } from "./toast";
import { Button } from "./ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "./ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";
import { Input } from "./ui/input";
import {
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuItem,
} from "./ui/sidebar";

const PureChatItem = ({
  chat,
  isActive,
  onDelete,
  setOpenMobile,
}: {
  chat: Chat;
  isActive: boolean;
  onDelete: (chatId: string) => void;
  setOpenMobile: (open: boolean) => void;
}) => {
  const [showRenameDialog, setShowRenameDialog] = useState(false);
  const [newTitle, setNewTitle] = useState(chat.title);
  const [isRenaming, setIsRenaming] = useState(false);
  const [showMoveDialog, setShowMoveDialog] = useState(false);
  const [isMoving, setIsMoving] = useState(false);
  const {
    data: projectsData,
    isLoading: loadingProjects,
    error: projectError,
  } = useSWR<{ projects: Project[] }>(
    showMoveDialog ? "/api/projects" : null,
    fetcher
  );

  const handleRename = async () => {
    if (!newTitle.trim() || newTitle === chat.title) {
      setShowRenameDialog(false);
      return;
    }

    setIsRenaming(true);

    try {
      const response = await fetch("/api/chat", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          id: chat.id,
          title: newTitle.trim(),
        }),
      });

      if (!response.ok) {
        throw new Error("对话重命名失败，请稍后重试。");
      }

      toast({
        type: "success",
        description: "对话标题已更新",
      });

      // Refresh the page to update the chat list
      window.location.reload();
    } catch (_error) {
      toast({
        type: "error",
        description: "对话重命名失败，请稍后重试。",
      });
    } finally {
      setIsRenaming(false);
      setShowRenameDialog(false);
    }
  };

  const moveChat = async (projectId: string | null) => {
    setIsMoving(true);
    try {
      const response = await fetch(`/api/chats/${chat.id}/project`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectId }),
      });
      if (!response.ok) {
        throw new Error("对话移动失败，请稍后重试。");
      }
      toast({
        type: "success",
        description: projectId ? "对话已移入项目" : "对话已移回历史对话",
      });
      setShowMoveDialog(false);
      window.location.reload();
    } catch (_error) {
      toast({ type: "error", description: "对话移动失败，请稍后重试。" });
    } finally {
      setIsMoving(false);
    }
  };

  return (
    <>
      <SidebarMenuItem>
        <SidebarMenuButton asChild isActive={isActive}>
          <Link href={`/chat/${chat.id}`} onClick={() => setOpenMobile(false)}>
            <span>{chat.title === "New chat" ? "新对话" : chat.title}</span>
          </Link>
        </SidebarMenuButton>

        <DropdownMenu modal={true}>
          <DropdownMenuTrigger asChild>
            <SidebarMenuAction
              className="mr-0.5 cursor-pointer data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground"
              showOnHover={!isActive}
            >
              <MoreHorizontalIcon />
              <span className="sr-only">更多操作</span>
            </SidebarMenuAction>
          </DropdownMenuTrigger>

          <DropdownMenuContent align="end" side="bottom">
            <DropdownMenuItem
              className="cursor-pointer"
              onSelect={() => {
                setNewTitle(chat.title);
                setShowRenameDialog(true);
              }}
            >
              <PencilEditIcon />
              <span>重命名</span>
            </DropdownMenuItem>
            <DropdownMenuItem
              className="cursor-pointer"
              onSelect={() => setShowMoveDialog(true)}
            >
              <FolderInput />
              <span>移入项目</span>
            </DropdownMenuItem>
            <DropdownMenuItem
              className="cursor-pointer text-destructive focus:bg-destructive/15 focus:text-destructive dark:text-red-500"
              onSelect={() => onDelete(chat.id)}
            >
              <TrashIcon />
              <span>删除</span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>

      <Dialog onOpenChange={setShowRenameDialog} open={showRenameDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>重命名对话</DialogTitle>
            <DialogDescription>输入新的对话标题。</DialogDescription>
          </DialogHeader>
          <Input
            aria-label="对话标题"
            onChange={(e) => setNewTitle(e.target.value)}
            onKeyDown={(e) => {
              if (
                e.key === "Enter" &&
                !e.nativeEvent.isComposing &&
                !isRenaming
              ) {
                handleRename();
              }
            }}
            placeholder="对话标题"
            value={newTitle}
          />
          <DialogFooter>
            <Button
              disabled={isRenaming}
              onClick={() => setShowRenameDialog(false)}
              variant="outline"
            >
              取消
            </Button>
            <Button disabled={isRenaming} onClick={handleRename}>
              {isRenaming ? "正在保存…" : "保存"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog onOpenChange={setShowMoveDialog} open={showMoveDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>移动对话</DialogTitle>
            <DialogDescription>
              移入项目后，这段对话可以检索项目资料，原有附件也会保留。
            </DialogDescription>
          </DialogHeader>
          <div className="max-h-72 space-y-1 overflow-y-auto">
            {chat.projectId && (
              <Button
                className="min-h-11 w-full justify-start"
                disabled={isMoving}
                onClick={() => moveChat(null)}
                variant="ghost"
              >
                移出项目
              </Button>
            )}
            {projectsData?.projects
              .filter((project) => project.id !== chat.projectId)
              .map((project) => (
                <Button
                  className="min-h-11 w-full justify-start"
                  disabled={isMoving}
                  key={project.id}
                  onClick={() => moveChat(project.id)}
                  variant="ghost"
                >
                  <span className="truncate">{project.name}</span>
                </Button>
              ))}
            {loadingProjects && (
              <p className="py-6 text-center text-muted-foreground text-sm">
                正在加载项目…
              </p>
            )}
            {projectError && !projectsData && (
              <p className="py-6 text-center text-destructive text-sm">
                项目加载失败，请关闭后重试。
              </p>
            )}
            {projectsData?.projects.length === 0 && (
              <p className="py-6 text-center text-muted-foreground text-sm">
                请先在侧栏创建项目，再移入这段对话。
              </p>
            )}
          </div>
          <DialogFooter>
            <Button onClick={() => setShowMoveDialog(false)} variant="outline">
              取消
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
};

export const ChatItem = memo(PureChatItem, (prevProps, nextProps) => {
  if (prevProps.isActive !== nextProps.isActive) {
    return false;
  }
  return true;
});
