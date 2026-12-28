import assert from "node:assert/strict";
import test from "node:test";
import { isTextFile, MAX_TEXT_BYTES, splitTextDocument } from "./text-document";

function encoded(text: string) {
  return new TextEncoder().encode(text).buffer as ArrayBuffer;
}

test("text chunks preserve byte order marks, CRLF and Unicode across boundaries", () => {
  for (const text of [
    "\uFEFF资料 🏔\r\n",
    `${"a".repeat(719)}🍃${"文档\r\n".repeat(300)}`,
    "a".repeat(MAX_TEXT_BYTES),
    `${"a".repeat(361)}\n\n${"b".repeat(550)}`,
  ]) {
    const chunks = splitTextDocument(encoded(text));
    assert.equal(chunks.join(""), text);
    assert.ok(
      chunks.every(
        (part) => part.length <= 720 && Buffer.from(part).toString() === part
      )
    );
  }
});

test("reject empty, binary, malformed and oversized uploads", () => {
  for (const buffer of [
    encoded("   "),
    encoded("a\0b"),
    new Uint8Array([0xfe, 0xfe]).buffer,
    encoded("a".repeat(MAX_TEXT_BYTES + 1)),
  ]) {
    assert.throws(() => splitTextDocument(buffer));
  }
});

test("accept Markdown with missing MIME while refusing disguised non-text files", () => {
  assert.ok(isTextFile({ type: "", name: "docs.MD" }));
  assert.ok(isTextFile({ type: "application/octet-stream", name: "说明.txt" }));
  assert.ok(!isTextFile({ type: "application/pdf", name: "docs.md" }));
  assert.ok(!isTextFile({ type: "", name: "docs.pdf" }));
});
