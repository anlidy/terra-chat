import LlamaCloud from "@llamaindex/llama-cloud";

let client: LlamaCloud | undefined;

function getClient(): LlamaCloud {
  client ??= new LlamaCloud({
    apiKey: process.env.LLAMA_CLOUD_API_KEY,
  });
  return client;
}

/**
 * One parsed page. `pageNumber` is the parser's 1-based page (slide or sheet
 * for Office files), or null for formats without pages such as TXT.
 */
export type ParsedPage = {
  pageNumber: number | null;
  markdown: string;
};

type MarkdownPage =
  | { success: true; page_number: number; markdown: string }
  | { success: false; page_number: number; error: string };

/**
 * Keep successful pages in order. Page headers and footers are returned by
 * LlamaCloud as separate fields, so they stay out of the chunk text.
 */
export function toParsedPages(pages: MarkdownPage[]): ParsedPage[] {
  const failed = pages.filter((page) => !page.success);
  if (failed.length > 0) {
    console.warn(
      `[parse] ${failed.length}/${pages.length} pages failed: ${failed
        .map((page) => page.page_number)
        .join(", ")}`
    );
  }
  const parsed = pages.flatMap((page) =>
    page.success && page.markdown.trim().length > 0
      ? [{ pageNumber: page.page_number, markdown: page.markdown }]
      : []
  );
  if (parsed.length === 0 && pages.length > 0) {
    throw new Error("Document parsing returned no readable pages");
  }
  return parsed.toSorted(
    (left, right) => (left.pageNumber ?? 0) - (right.pageNumber ?? 0)
  );
}

export async function parseDocument(
  buffer: ArrayBuffer,
  fileName: string,
  fileType?: string
): Promise<ParsedPage[]> {
  if (fileType === "txt" || fileName.toLowerCase().endsWith(".txt")) {
    return [{ pageNumber: null, markdown: new TextDecoder().decode(buffer) }];
  }

  const file = new File([buffer], fileName);
  const llamaCloud = getClient();
  const fileObj = await llamaCloud.files.create({ file, purpose: "parse" });

  // Per-page markdown instead of markdown_full, so every chunk keeps the page
  // it came from (needed for citations and page-level evaluation).
  const result = await llamaCloud.parsing.parse({
    file_id: fileObj.id,
    version: "latest",
    tier: "fast",
    expand: ["markdown"],
  });
  if (!result.markdown) {
    throw new Error("Document parsing returned no markdown pages");
  }
  return toParsedPages(result.markdown.pages);
}
