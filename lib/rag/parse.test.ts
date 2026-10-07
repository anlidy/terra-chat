import assert from "node:assert/strict";
import test from "node:test";

import { chunkPages } from "./chunk";
import { parseDocument, toParsedPages } from "./parse";

test("plain text documents are parsed locally as one page-less page", async () => {
  const contents = "本地文本解析\nwithout a cloud parser";
  const buffer = Uint8Array.from(new TextEncoder().encode(contents)).buffer;

  assert.deepEqual(await parseDocument(buffer, "sample.txt", "txt"), [
    { pageNumber: null, markdown: contents },
  ]);
});

test("parsed pages keep page numbers and skip failed or empty pages", () => {
  assert.deepEqual(
    toParsedPages([
      { success: true, page_number: 2, markdown: "Second page" },
      { success: false, page_number: 3, error: "OCR failed" },
      { success: true, page_number: 1, markdown: "First page" },
      { success: true, page_number: 4, markdown: "  " },
    ]),
    [
      { pageNumber: 1, markdown: "First page" },
      { pageNumber: 2, markdown: "Second page" },
    ]
  );
});

test("a document whose pages all failed is an error", () => {
  assert.throws(
    () =>
      toParsedPages([{ success: false, page_number: 1, error: "OCR failed" }]),
    /no readable pages/
  );
});

test("chunks inherit the page they came from", () => {
  const chunks = chunkPages([
    { pageNumber: 1, markdown: "# Revenue\n\nRevenue grew 10%." },
    { pageNumber: 2, markdown: "# Costs\n\nCosts fell 5%." },
    { pageNumber: null, markdown: "No pages here." },
  ]);

  assert.deepEqual(
    chunks.map((chunk) => chunk.pageNumber),
    [1, 2, undefined]
  );
  assert.ok(chunks[0]?.content.includes("Revenue grew"));
  assert.ok(chunks[1]?.content.includes("Costs fell"));
});
