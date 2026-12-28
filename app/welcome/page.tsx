import { ArrowUpRight } from "lucide-react";
import { TerraMark } from "@/components/terra-mark";
import { Button } from "@/components/ui/button";
import { readerLibrary } from "@/lib/rag/reader-library";

// Keep this page useful in a link preview, even without cookies or JavaScript.
const example = readerLibrary.find(
  (chunk) => chunk.fileName === "文档问答.md" && chunk.chunkIndex === 3
);

export default function WelcomePage() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center gap-8 px-6 py-12">
      <header>
        <div className="mb-5 flex items-center gap-2 font-semibold">
          <TerraMark className="size-7 text-teal-800 dark:text-teal-300" />
          Terra Chat
        </div>
        <h1 className="font-semibold text-2xl tracking-tight">
          从文档里查找答案和出处
        </h1>
        <p className="mt-3 text-muted-foreground text-sm leading-6">
          上传 TXT 或 Markdown
          文件，输入关键词就能查到原文。接入自己的模型后，可以对照多份资料提问，点击引用核对出处。
        </p>
      </header>
      {example && (
        <section aria-label="示例问答">
          <h2 className="font-medium">向量检索超时了怎么办？</h2>
          <blockquote className="mt-3 border-teal-700/50 border-l-2 pl-4 text-sm leading-6">
            {example.content}
            <footer className="mt-2 text-muted-foreground text-xs">
              示例资料 · {example.fileName} · 片段 {example.chunkIndex + 1}
            </footer>
          </blockquote>
        </section>
      )}
      <div className="border-t pt-6">
        <p className="text-muted-foreground text-sm leading-6">
          请在浏览器中允许本站使用 Cookie，以便保存和找回对话。
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-5">
          <form action="/" method="get">
            <Button className="min-h-11" type="submit">
              打开对话
            </Button>
          </form>
          <a
            className="inline-flex min-h-11 items-center gap-1 text-sm hover:underline"
            href="https://github.com/anlidy/terra-chat"
          >
            查看源码 <ArrowUpRight aria-hidden className="size-4" />
          </a>
        </div>
      </div>
    </main>
  );
}
