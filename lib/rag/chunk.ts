import { MarkdownNodeParser } from "@llamaindex/core/node-parser";
import { Document } from "@llamaindex/core/schema";

const parser = new MarkdownNodeParser();
const MAX_CHARS = 1000; // ~1500 tokens fallback

export interface ChunkWithMetadata {
  content: string;
  pageNumber?: number;
}

/**
 * Split one page (or a whole page-less document) into chunks. Every chunk
 * inherits the page number of the page it came from.
 */
export function chunkMarkdown(
  markdown: string,
  pageNumber?: number
): ChunkWithMetadata[] {
  const nodes = parser.getNodesFromDocuments([
    new Document({ text: markdown }),
  ]);
  const chunks: ChunkWithMetadata[] = [];

  for (const node of nodes) {
    const text = node.getText();

    if (text.length <= MAX_CHARS) {
      chunks.push({ content: text, pageNumber });
    } else {
      // fallback: split oversized nodes by paragraph
      const parts = text.split(/\n\n+/);
      let current = "";
      for (const part of parts) {
        if ((current + part).length > MAX_CHARS && current) {
          chunks.push({
            content: current.trim(),
            pageNumber,
          });
          current = part;
        } else {
          current = current ? `${current}\n\n${part}` : part;
        }
      }
      if (current.trim()) {
        chunks.push({
          content: current.trim(),
          pageNumber,
        });
      }
    }
  }

  return chunks.filter((c) => c.content.length > 0);
}

/**
 * Chunk parsed pages separately so chunks never span two pages.
 */
export function chunkPages(
  pages: Array<{ pageNumber: number | null; markdown: string }>
): ChunkWithMetadata[] {
  return pages.flatMap((page) =>
    chunkMarkdown(page.markdown, page.pageNumber ?? undefined)
  );
}
