"use client";

import type { UseChatHelpers } from "@ai-sdk/react";
import {
  ArrowUpLeft,
  FileCode2,
  FileText,
  Layers3,
  ListChecks,
  MessageCircleQuestion,
  Timer,
} from "lucide-react";
import type { ChatMessage } from "@/lib/types";

const examples = [
  { label: "文档问答", question: "向量检索超时了怎么办？", Icon: Layers3 },
  { label: "文件审阅", question: "审阅时文件被改了怎么办？", Icon: FileCode2 },
  { label: "流式渲染", question: "流式输出为什么会卡顿？", Icon: Timer },
];
const prompts = [
  {
    label: "拆解问题",
    question: "帮我设计一个可追溯原文的问答系统",
    Icon: ListChecks,
  },
  {
    label: "学习",
    question: "用一段代码演示浏览器如何合并流式更新",
    Icon: FileText,
  },
  {
    label: "模拟面试",
    question: "围绕检索增强生成，向我提一个面试问题",
    Icon: MessageCircleQuestion,
  },
];

export function SuggestedActions({
  chatId,
  sendMessage,
  reader,
}: {
  chatId: string;
  sendMessage: UseChatHelpers<ChatMessage>["sendMessage"];
  reader: boolean;
}) {
  return (
    <div className="mt-2 w-full px-1 sm:px-3" data-testid="suggested-actions">
      <div className="mb-2 text-muted-foreground text-xs">
        {reader ? "示例资料" : "试着问问"}
      </div>
      {(reader ? examples : prompts).map(({ label, question, Icon }) => (
        <button
          className="group -mx-2 flex min-h-12 w-[calc(100%+1rem)] items-center gap-3 rounded-lg px-2 py-2 text-left text-sm transition-colors hover:bg-muted focus-visible:outline-teal-700 sm:gap-4"
          key={label}
          onClick={() => {
            window.history.pushState({}, "", `/chat/${chatId}`);
            sendMessage({
              role: "user",
              parts: [{ type: "text", text: question }],
            });
          }}
          type="button"
        >
          <Icon
            className="size-[17px] shrink-0 text-teal-800 dark:text-teal-300"
            strokeWidth={1.7}
          />
          <span className="hidden w-[5.5rem] shrink-0 text-muted-foreground sm:inline">
            {label}
          </span>
          <span className="flex-1">{question}</span>
          <ArrowUpLeft className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:-translate-x-0.5 group-hover:-translate-y-0.5" />
        </button>
      ))}
    </div>
  );
}
