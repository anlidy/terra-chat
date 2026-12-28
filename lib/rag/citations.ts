import type { RetrievedChunk } from "./types";

// Only identifiers and display metadata travel with the assistant message.
// Reading a private excerpt requires a fresh, chat-scoped lookup.
export type DocumentSource = Pick<
  RetrievedChunk,
  "chunkId" | "resourceId" | "fileName" | "pageNumber" | "chunkIndex"
> & {
  number: number;
  origin: "library" | "example";
};

export type SourcePart = {
  type: "data-citation";
  id: string;
  data: DocumentSource;
};

export function sourcePart(source: DocumentSource): SourcePart {
  return { type: "data-citation", id: source.chunkId, data: source };
}

export function messageSources(
  parts: readonly { type: string }[]
): DocumentSource[] {
  const numbers = new Set<number>();
  const ids = new Set<string>();
  const sources: DocumentSource[] = [];
  for (const part of parts) {
    if (part.type !== "data-citation") {
      continue;
    }
    const source = (part as SourcePart).data;
    if (
      !source ||
      !Number.isSafeInteger(source.number) ||
      source.number < 1 ||
      typeof source.fileName !== "string" ||
      typeof source.chunkId !== "string" ||
      typeof source.resourceId !== "string" ||
      !Number.isSafeInteger(source.chunkIndex) ||
      (source.pageNumber !== null &&
        !Number.isSafeInteger(source.pageNumber)) ||
      (source.origin !== "library" && source.origin !== "example") ||
      ids.has(source.chunkId) ||
      numbers.has(source.number)
    ) {
      continue;
    }
    numbers.add(source.number);
    ids.add(source.chunkId);
    sources.push(source);
  }
  return sources.sort((a, b) => a.number - b.number);
}

export function createCitationBook(
  publish: (part: SourcePart) => void,
  existing: DocumentSource[] = []
) {
  const byId = new Map(existing.map((s) => [s.chunkId, s]));
  const content = new Map<string, string>();
  let lastNumber = Math.max(0, ...existing.map((s) => s.number));

  function register(
    chunk: RetrievedChunk,
    origin: DocumentSource["origin"] = "library"
  ) {
    const { chunkId, resourceId, fileName, chunkIndex, pageNumber } = chunk;
    content.set(chunkId, chunk.content);
    const found = byId.get(chunkId);
    if (found) {
      return found;
    }
    const source: DocumentSource = {
      chunkId,
      resourceId,
      fileName,
      chunkIndex,
      pageNumber,
      number: ++lastNumber,
      origin,
    };
    byId.set(chunkId, source);
    publish(sourcePart(source));
    return source;
  }

  // Raw excerpts go to the model for this request only. They are omitted
  // from tool output stored by the UI stream and previous conversation turns.
  function excerpt(source: DocumentSource) {
    return {
      citation: `[S${source.number}]`,
      fileName: source.fileName,
      pageNumber: source.pageNumber,
      content: content.get(source.chunkId),
    };
  }

  return { register, excerpt };
}

export type CitationBook = ReturnType<typeof createCitationBook>;

// A shared conversation grants access to the answer, not the private library.
export function publicMessageParts<
  T extends { type: string; toolName?: string },
>(parts: T[]): T[] {
  return parts.filter((part) => {
    const name =
      part.type === "dynamic-tool"
        ? part.toolName
        : part.type.replace(/^tool-/, "");
    return (
      part.type !== "file" &&
      part.type !== "data-citation" &&
      name !== "retrieveDocuments" &&
      name !== "getDocumentsStatus"
    );
  });
}
