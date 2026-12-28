import type {
  RetrievalDiagnostics,
  RetrievalStrategy,
  RetrievedChunk,
} from "./types";

export { RetrievalUnavailableError } from "./types";

export type DocumentRetrievalInput = {
  signal?: AbortSignal;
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
  /** Adapters that require a precomputed vector can still request one. */
  embed?: (query: string, signal?: AbortSignal) => Promise<number[]>;
  search: (input: SearchInput) => Promise<RetrievedChunk[]>;
};

export function createDocumentRetriever({
  embed,
  search,
}: RetrieverDependencies): (
  input: DocumentRetrievalInput
) => Promise<RetrievedChunk[]> {
  return async (input) => {
    input.signal?.throwIfAborted();
    const query = input.query.trim();
    if (query.length === 0) {
      throw new Error("Retrieval query must not be empty");
    }

    const strategy = input.strategy ?? "hybrid";
    let embedding: number[] | undefined;
    if (embed && strategy !== "lexical") {
      const startedAt = performance.now();
      embedding = await embed(query, input.signal);
      input.signal?.throwIfAborted();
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
  input.signal?.throwIfAborted();
  let scope = input.scope;
  if (!scope && input.chatId) {
    const { getRetrievalScopeForChat } = await import("@/lib/db/queries");
    scope =
      (await getRetrievalScopeForChat({ chatId: input.chatId })) ?? undefined;
  }
  input.signal?.throwIfAborted();
  if (
    !scope?.principalId ||
    scope.collectionIds.length === 0 ||
    input.documentIds?.length === 0
  ) {
    return [];
  }

  // Let the vector branch embed the query while full-text search is running.
  const { hybridSearch } = await import("./hybrid-search");
  return createDocumentRetriever({ search: hybridSearch })({ ...input, scope });
}
