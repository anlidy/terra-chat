import type {
  RetrievalDiagnostics,
  RetrievalStrategy,
  RetrievedChunk,
} from "./types";

export type DocumentRetrievalInput = {
  chatId?: string;
  scope?: {
    principalId: string;
    collectionIds: string[];
  };
  query: string;
  documentIds?: string[];
  limit?: number;
  strategy?: RetrievalStrategy;
  useRerank?: boolean;
  minRerankScore?: number | null;
  diagnostics?: RetrievalDiagnostics;
};

type SearchInput = DocumentRetrievalInput & {
  query: string;
  strategy: RetrievalStrategy;
  embedding?: number[];
};

type RetrieverDependencies = {
  embed: (query: string) => Promise<number[]>;
  search: (input: SearchInput) => Promise<RetrievedChunk[]>;
};

export function createDocumentRetriever({
  embed,
  search,
}: RetrieverDependencies): (
  input: DocumentRetrievalInput
) => Promise<RetrievedChunk[]> {
  return async (input) => {
    const query = input.query.trim();
    if (query.length === 0) {
      throw new Error("Retrieval query must not be empty");
    }

    const strategy = input.strategy ?? "hybrid";
    let embedding: number[] | undefined;
    if (strategy !== "lexical") {
      const startedAt = performance.now();
      embedding = await embed(query);
      if (input.diagnostics) {
        input.diagnostics.embedMs = performance.now() - startedAt;
      }
    }
    return search({ ...input, query, strategy, embedding });
  };
}

export async function retrieveDocumentChunks(
  input: DocumentRetrievalInput
): Promise<RetrievedChunk[]> {
  let scope = input.scope;
  if (!scope && input.chatId) {
    const { getRetrievalScopeForChat } = await import("@/lib/db/queries");
    scope =
      (await getRetrievalScopeForChat({ chatId: input.chatId })) ?? undefined;
  }
  if (!scope || scope.collectionIds.length === 0) {
    return [];
  }

  const [{ embedText }, { hybridSearch }] = await Promise.all([
    import("./embed"),
    import("./hybrid-search"),
  ]);
  return createDocumentRetriever({
    embed: embedText,
    search: hybridSearch,
  })({ ...input, scope });
}
