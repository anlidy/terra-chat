// Small UTF-8 notes can be stored losslessly in the existing chunk rows.
// Use a distinct version so a vector-indexed copy is never mistaken for one.
export const TEXT_PIPELINE_VERSION = "terra-text-v2";
export const TEXT_STORAGE = "urn:terra:chunk-text";
export const MAX_TEXT_BYTES = 64 * 1024;
export const MAX_TEXT_CHUNKS = 192;
export const TEXT_MEDIA_TYPES = ["text/plain", "text/markdown"];

export function isTextFile(file: { type: string; name?: string }) {
  return (
    TEXT_MEDIA_TYPES.includes(file.type) ||
    ((!file.type || file.type === "application/octet-stream") &&
      /\.(md|txt|markdown)$/i.test(file.name ?? ""))
  );
}

export function splitTextDocument(buffer: ArrayBuffer): string[] {
  if (buffer.byteLength > MAX_TEXT_BYTES) {
    throw new Error("文本资料大小不能超过 64 KB。");
  }
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
      buffer
    );
  } catch {
    throw new Error("请将文件另存为 UTF-8 编码。");
  }
  if (!text.trim() || text.includes("\u0000")) {
    throw new Error("请选择包含正文的 UTF-8 文本文件。");
  }
  const chunks: string[] = [];
  // Prefer a paragraph, line or sentence break. Preserve every delimiter so
  // that the authenticated download endpoint can reassemble the original.
  let offset = 0;
  while (offset < text.length) {
    const sample = text.slice(offset, offset + 720);
    let size = sample.length;
    if (offset + size < text.length) {
      for (const separator of ["\n\n", "\n", "。", ". ", " "]) {
        const end = sample.lastIndexOf(separator);
        if (end >= 360) {
          size = end + separator.length;
          break;
        }
      }
      if (/[\uD800-\uDBFF]/u.test(sample.charAt(size - 1))) {
        size -= 1;
      }
    }
    chunks.push(text.slice(offset, offset + size));
    offset += size;
  }
  if (chunks.length > MAX_TEXT_CHUNKS) {
    throw new Error("文件分段过多，请拆成几个较短的文件后重试。");
  }
  return chunks;
}
