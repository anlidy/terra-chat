"use client";

import {
  BookOpen,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  ExternalLink,
  FileText,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { DocumentSource } from "@/lib/rag/citations";

function location(source: DocumentSource) {
  return source.pageNumber != null
    ? `第 ${source.pageNumber} 页`
    : `片段 ${source.chunkIndex + 1}`;
}

export type CitationProps = {
  sources: DocumentSource[];
  onOpen: (source: DocumentSource) => void;
};

export function SourceLink({
  source,
  onOpen,
}: {
  source: DocumentSource;
  onOpen: CitationProps["onOpen"];
}) {
  return (
    <button
      aria-label={`查看引用 S${source.number}，${source.fileName}，${location(source)}`}
      className="mx-0.5 inline-flex min-h-6 min-w-7 items-center justify-center rounded-md bg-teal-800/10 px-1.5 align-middle font-medium font-mono text-teal-800 text-xs transition-colors hover:bg-teal-800/20 focus-visible:outline-teal-700 dark:bg-teal-200/10 dark:text-teal-200"
      data-testid="source-link"
      onClick={() => onOpen(source)}
      title={`${source.fileName} · ${location(source)}`}
      type="button"
    >
      S{source.number}
    </button>
  );
}

// Only the final marker of each server-generated quote is interactive.
// File contents remain plain text, including Markdown and other bracketed text.
export function ReaderText({
  text,
  sources,
  onOpen,
}: CitationProps & { text: string }) {
  return (
    <div className="space-y-4 text-[15px] leading-7 [overflow-wrap:anywhere]">
      {text.split("\n\n").map((paragraph) => {
        const marker = / \[S(\d+)\]$/u.exec(paragraph);
        const source =
          marker && sources.find((s) => s.number === Number(marker[1]));
        return (
          <p key={paragraph}>
            {source && marker ? (
              <>
                {paragraph.slice(0, marker.index)}{" "}
                <SourceLink onOpen={onOpen} source={source} />
              </>
            ) : (
              paragraph
            )}
          </p>
        );
      })}
    </div>
  );
}

type ExcerptState = { content: string } | { error: string } | null;

function Excerpt({
  chatId,
  source,
}: {
  chatId: string;
  source: DocumentSource;
}) {
  const [excerpt, setExcerpt] = useState<ExcerptState>(null);
  const [copied, setCopied] = useState(false);
  const loading = excerpt === null;

  useEffect(() => {
    if (!loading) {
      return;
    }
    const controller = new AbortController();
    async function read() {
      try {
        const response = await fetch(
          `/api/chats/${chatId}/sources/${source.chunkId}`,
          {
            signal: controller.signal,
            cache: "no-store",
          }
        );
        if (response.status === 404 || response.status === 403) {
          setExcerpt({ error: "资料已移除，或当前对话已无权访问。" });
          return;
        }
        if (!response.ok) {
          throw new Error("The requested excerpt could not be verified");
        }
        const data = await response.json();
        if (
          data.chunkId !== source.chunkId ||
          data.resourceId !== source.resourceId ||
          typeof data.content !== "string"
        ) {
          throw new Error("The requested excerpt could not be verified");
        }
        if (!controller.signal.aborted) {
          setExcerpt({ content: data.content });
        }
      } catch {
        if (!controller.signal.aborted) {
          setExcerpt({ error: "暂时无法读取原文，请重试。" });
        }
      }
    }
    read();
    return () => controller.abort();
  }, [chatId, source.chunkId, source.resourceId, loading]);

  if (!excerpt) {
    return (
      <output className="py-10 text-center text-muted-foreground text-sm">
        正在读取原文…
      </output>
    );
  }
  if ("error" in excerpt) {
    return (
      <div className="py-5 text-sm" role="alert">
        {excerpt.error}
        <Button
          className="ml-2"
          onClick={() => {
            setExcerpt(null);
          }}
          type="button"
          variant="outline"
        >
          重试
        </Button>
      </div>
    );
  }

  return (
    <>
      <blockquote
        className="max-h-[45dvh] overflow-y-auto whitespace-pre-wrap border-teal-700/50 border-l-2 pl-4 text-[15px] leading-7 [overflow-wrap:anywhere]"
        data-testid="source-excerpt"
      >
        {excerpt.content}
      </blockquote>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button
          className="min-h-11 gap-2 px-2"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(excerpt.content);
              setCopied(true);
            } catch {
              toast.error("复制失败，请选中原文后手动复制。");
            }
          }}
          type="button"
          variant="ghost"
        >
          {copied ? <Check /> : <Copy />}
          {copied ? "已复制" : "复制原文"}
        </Button>
        {source.origin === "library" && (
          <Button asChild className="min-h-11 gap-2 px-2" variant="outline">
            <a
              href={`/api/resources/${source.resourceId}/content${source.pageNumber ? `#page=${source.pageNumber}` : ""}`}
              rel="noopener noreferrer"
              target="_blank"
            >
              打开原文件
              <ExternalLink />
            </a>
          </Button>
        )}
      </div>
    </>
  );
}

export function MessageSources({
  chatId,
  sources,
  selected,
  onOpen,
  onClose,
}: CitationProps & {
  chatId: string;
  selected: DocumentSource | null;
  onClose: () => void;
}) {
  const trigger = useRef<HTMLElement | null>(null);
  const index = sources.findIndex((item) => item.chunkId === selected?.chunkId);
  const previous = sources[index - 1];
  const next = sources[index + 1];
  return (
    <>
      <details className="group/sources max-w-full self-start text-sm">
        <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-lg text-muted-foreground hover:text-foreground [&::-webkit-details-marker]:hidden">
          <BookOpen className="size-4" />
          {sources[0]?.origin === "example" ? "示例资料" : "检索结果"} ·{" "}
          {sources.length} 段原文
          <ChevronDown className="size-4 transition-transform group-open/sources:rotate-180" />
        </summary>
        {sources.map((source) => (
          <button
            className="flex min-h-11 w-full items-center gap-2 rounded-lg px-2 text-left hover:bg-muted"
            key={source.chunkId}
            onClick={() => onOpen(source)}
            type="button"
          >
            <span className="font-mono text-teal-800 text-xs dark:text-teal-300">
              S{source.number}
            </span>
            <FileText className="size-4 shrink-0 text-muted-foreground" />
            <span className="max-w-[42vw] truncate">{source.fileName}</span>
            <span className="ml-auto whitespace-nowrap text-muted-foreground text-xs">
              {location(source)}
            </span>
          </button>
        ))}
      </details>
      <Dialog
        onOpenChange={(open) => {
          if (!open) {
            onClose();
          }
        }}
        open={Boolean(selected)}
      >
        {selected && (
          <DialogContent
            className="max-h-[92dvh] w-[calc(100%-2rem)] max-w-xl grid-cols-[minmax(0,1fr)] overflow-y-auto rounded-2xl p-5 sm:p-6 [&>button]:-m-2 [&>button]:p-2"
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              trigger.current?.focus();
            }}
            onOpenAutoFocus={() => {
              trigger.current = document.activeElement as HTMLElement;
            }}
          >
            <DialogHeader className="space-y-1.5 pr-7 text-left">
              <DialogTitle className="break-all leading-6">
                {selected.fileName}
              </DialogTitle>
              <DialogDescription>
                引用 S{selected.number} · {location(selected)} ·{" "}
                {selected.origin === "example" ? "示例资料" : "当前对话的资料"}
              </DialogDescription>
            </DialogHeader>
            <Excerpt chatId={chatId} key={selected.chunkId} source={selected} />
            {sources.length > 1 && (
              <div className="flex items-center justify-between gap-2 border-t pt-2">
                <Button
                  className="min-h-11 gap-1 px-1"
                  disabled={!previous}
                  onClick={() => previous && onOpen(previous)}
                  type="button"
                  variant="ghost"
                >
                  <ChevronLeft />
                  上一条
                </Button>
                <span className="text-muted-foreground text-xs">
                  {index + 1} / {sources.length}
                </span>
                <Button
                  className="min-h-11 gap-1 px-1"
                  disabled={!next}
                  onClick={() => next && onOpen(next)}
                  type="button"
                  variant="ghost"
                >
                  下一条
                  <ChevronRight />
                </Button>
              </div>
            )}
          </DialogContent>
        )}
      </Dialog>
    </>
  );
}
