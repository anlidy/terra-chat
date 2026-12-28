import type { UIMessageStreamWriter } from "ai";
import { getDocumentsByChat, getRetrievalScopeForChat } from "@/lib/db/queries";
import type { CitationBook } from "@/lib/rag/citations";
import { rankPassages, readerLibrary } from "@/lib/rag/reader";
import { retrieveDocumentChunks } from "@/lib/rag/retrieve";
import type { ChatMessage } from "@/lib/types";

// In reader mode the excerpts are quoted as plain text. Never treat an
// uploaded link, Markdown directive or another [S1] as assistant markup.
function quoteExcerpt(text: string) {
  const normalized = text.trim().replaceAll(/\s+/gu, " ");
  const excerpt = Array.from(normalized).slice(0, 1200).join("");
  return excerpt + (excerpt.length < normalized.length ? "…" : "");
}

export async function writeReaderResponse({
  chatId,
  userId,
  query,
  writer,
  book,
  signal,
}: {
  chatId: string;
  userId: string;
  query: string;
  writer: UIMessageStreamWriter<ChatMessage>;
  book: CitationBook;
  signal: AbortSignal;
}) {
  const documents = await getDocumentsByChat({ chatId, userId });
  const useExamples = documents.length === 0;
  const ready = documents.filter((doc) => doc.status === "ready");
  const candidates = useExamples
    ? readerLibrary
    : await retrieveDocumentChunks({
        scope:
          (await getRetrievalScopeForChat({ chatId, userId })) ?? undefined,
        query,
        documentIds: ready.map((doc) => doc.id),
        strategy: "lexical",
        useRerank: false,
        limit: 16,
        signal,
      });
  signal.throwIfAborted();
  const matches = rankPassages(query, candidates);
  let text = useExamples
    ? "示例资料里没有找到相关段落。可以问「向量检索超时了怎么办？」，也可以上传 TXT 或 Markdown 文件检索自己的资料。"
    : "当前资料里没有找到相关段落。试试文件中出现过的名称、数字或关键词。";
  if (!useExamples && !ready.length) {
    text = "当前资料还不能检索。请检查文件处理状态，再重试。";
  } else if (matches.length) {
    text = matches
      .map((chunk) => {
        const source = book.register(
          chunk,
          useExamples ? "example" : "library"
        );
        return `${quoteExcerpt(chunk.content)} [S${source.number}]`;
      })
      .join("\n\n");
  }
  writer.write({ type: "data-reader", data: true });
  writer.write({ type: "text-start", id: "reader" });
  writer.write({ type: "text-delta", id: "reader", delta: text });
  writer.write({ type: "text-end", id: "reader" });
  writer.write({ type: "finish", finishReason: "stop" });
}
