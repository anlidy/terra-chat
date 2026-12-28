import assert from "node:assert/strict";
import test from "node:test";
import { markCitations } from "./citation-markers";
import {
  createCitationBook,
  messageSources,
  publicMessageParts,
  type SourcePart,
} from "./citations";
import { readerLibrary } from "./reader-library";

test("active and tool retrieval share stable per-turn IDs without sending raw text in the metadata", () => {
  const parts: SourcePart[] = [];
  const book = createCitationBook((part) => parts.push(part));
  const chunk = readerLibrary[0];
  const first = book.register({
    ...chunk,
    vectorDistance: 0.3,
    rerankScore: 1,
  });
  assert.equal(book.register(chunk), first);
  const second = book.register(readerLibrary[1]);
  assert.equal(first.number, 1);
  assert.equal(second.number, 2);
  assert.equal(parts.length, 2);
  assert.equal(JSON.stringify(parts).includes(chunk.content), false);
  assert.deepEqual(Object.keys(first).sort(), [
    "chunkId",
    "chunkIndex",
    "fileName",
    "number",
    "origin",
    "pageNumber",
    "resourceId",
  ]);
  assert.deepEqual(book.excerpt(first), {
    citation: "[S1]",
    fileName: chunk.fileName,
    pageNumber: null,
    content: chunk.content,
  });
  const afterApproval = createCitationBook(
    (part) => parts.push(part),
    messageSources(parts)
  );
  assert.equal(afterApproval.register(chunk).number, 1);
  assert.equal(afterApproval.register(readerLibrary[2]).number, 3);
  assert.equal(parts.length, 3);
});

test("deduplicate by number and chunk, ignore malformed parts and unknown origins", () => {
  const parts: SourcePart[] = [];
  const book = createCitationBook((part) => parts.push(part));
  const first = book.register(readerLibrary[0]);
  const second = book.register(readerLibrary[1]);
  const invalid = [
    { ...first, number: 0 },
    { ...first, number: Number.NaN },
    { ...first, chunkIndex: "1" },
    { ...first, origin: "unknown" },
    { ...first, chunkId: undefined },
  ].map((data) => ({ type: "data-citation", data }));
  assert.deepEqual(messageSources([...invalid, parts[1], parts[1], parts[0]]), [
    first,
    second,
  ]);
});

test("shared responses exclude attachments, citation targets and tool retrieval payloads", () => {
  const text = { type: "text", text: "Public answer" };
  assert.deepEqual(
    publicMessageParts([
      text,
      { type: "data-citation" },
      { type: "file" },
      { type: "tool-retrieveDocuments" },
      { type: "dynamic-tool", toolName: "getDocumentsStatus" },
    ]),
    [text]
  );
});

test("Markdown citations stay literal in links and code and when no matching reference exists", () => {
  const text = { type: "text", value: "[S1] and [S4] [S2]" };
  const pre = { type: "element", tagName: "pre", children: [text] };
  const anchor = { type: "element", tagName: "a", children: [text] };
  const tree = { type: "root", children: [text, pre, anchor] };
  markCitations(tree, new Set([1, 2]));
  assert.deepEqual(
    tree.children
      .slice(0, 3)
      .map((item) => ("tagName" in item ? item.tagName : item.value)),
    ["sup", " and [S4] ", "sup"]
  );
  assert.deepEqual(pre.children, [text]);
  assert.deepEqual(anchor.children, [text]);
});
