import { resolveMinRerankScore } from "./config";
import { EmbeddingConfigurationError, embedText } from "./embed";
import { reciprocalRankFusion } from "./fusion";
import { applyRelevanceThreshold } from "./relevance";
import { rerankDocuments } from "./rerank";
import type { DocumentRetrievalInput } from "./retrieve";
import {
  type LexicalSearchResult,
  type RankedSearchResult,
  RetrievalUnavailableError,
  type RetrievedChunk,
  type VectorSearchResult,
} from "./types";

type HybridSearchInput = DocumentRetrievalInput & {
  /** Callers with a precomputed vector can skip embedding. */
  embedding?: number[];
  vectorLimit?: number;
  lexicalLimit?: number;
};

type SearchFilter = {
  scope: NonNullable<HybridSearchInput["scope"]>;
  documentIds?: string[];
  limit: number;
  signal?: AbortSignal;
};

export type SearchDependencies = {
  embed: typeof embedText;
  vector: (
    input: SearchFilter & { embedding: number[] }
  ) => Promise<VectorSearchResult[]>;
  lexical: (
    input: SearchFilter & { query: string }
  ) => Promise<LexicalSearchResult[]>;
  rerank: (input: {
    query: string;
    documents: RetrievedChunk[];
    topK: number;
    requireScores: boolean;
    signal?: AbortSignal;
  }) => Promise<RetrievedChunk[]>;
};

async function getSearchDependencies(): Promise<SearchDependencies> {
  const { lexicalSearch, similaritySearch } = await import("@/lib/db/queries");
  return {
    embed: embedText,
    lexical: lexicalSearch,
    vector: similaritySearch,
    rerank: rerankDocuments,
  };
}

async function timed<T>(
  run: () => Promise<T>,
  record: (milliseconds: number) => void
): Promise<T> {
  const startedAt = performance.now();
  try {
    return await run();
  } finally {
    record(performance.now() - startedAt);
  }
}

function failureCode(
  stage: "embedding" | "vector" | "lexical",
  error: unknown
) {
  if (error instanceof EmbeddingConfigurationError) {
    return "embedding_unconfigured";
  }
  const timedOut =
    error instanceof Error &&
    (error.name === "TimeoutError" ||
      (error.cause instanceof Error && error.cause.name === "TimeoutError"));
  return `${stage}_${timedOut ? "timeout" : "failed"}`;
}

export async function hybridSearch(
  {
    scope,
    query,
    embedding,
    documentIds,
    limit = 5,
    vectorLimit = 20,
    lexicalLimit = 20,
    useRerank = true,
    strategy = "hybrid",
    minRerankScore = useRerank ? resolveMinRerankScore() : null,
    diagnostics = {},
    signal,
  }: HybridSearchInput,
  dependencies?: SearchDependencies
): Promise<RetrievedChunk[]> {
  signal?.throwIfAborted();
  if (
    !scope?.principalId ||
    scope.collectionIds.length === 0 ||
    documentIds?.length === 0
  ) {
    return [];
  }
  const search = dependencies ?? (await getSearchDependencies());
  signal?.throwIfAborted();
  const filters = { scope, documentIds, signal };
  let vectorStage: "embedding" | "vector" = "embedding";
  const searchVector = async () => {
    const vector =
      embedding ??
      (await timed(
        () => search.embed(query, signal),
        (elapsed) => {
          diagnostics.embedMs = elapsed;
        }
      ));
    signal?.throwIfAborted();
    vectorStage = "vector";
    return timed(
      () =>
        search.vector({ ...filters, embedding: vector, limit: vectorLimit }),
      (elapsed) => {
        diagnostics.vectorMs = elapsed;
      }
    );
  };
  const searchLexical = () =>
    timed(
      () => search.lexical({ ...filters, query, limit: lexicalLimit }),
      (elapsed) => {
        diagnostics.lexicalMs = elapsed;
      }
    );

  // Wait for both adapters to settle, even on cancellation. A failed branch
  // has no candidate count, while a successful search can legitimately get 0.
  const [vector, lexical] = await Promise.allSettled([
    strategy === "lexical" ? [] : searchVector(),
    strategy === "vector" ? [] : searchLexical(),
  ]);
  signal?.throwIfAborted();

  const failures: string[] = [];
  const ranked: RankedSearchResult[] = [];
  if (vector.status === "rejected") {
    diagnostics.vectorError = failureCode(vectorStage, vector.reason);
    failures.push(diagnostics.vectorError);
  } else if (strategy !== "lexical") {
    diagnostics.vectorCount = vector.value.length;
    ranked.push(
      ...vector.value.map((row, i) => ({
        ...row,
        source: "vector" as const,
        rank: i + 1,
      }))
    );
  }
  if (lexical.status === "rejected") {
    diagnostics.lexicalError = failureCode("lexical", lexical.reason);
    failures.push(diagnostics.lexicalError);
  } else if (strategy !== "vector") {
    diagnostics.lexicalCount = lexical.value.length;
    ranked.push(
      ...lexical.value.map((row, i) => ({
        ...row,
        source: "lexical" as const,
        rank: i + 1,
      }))
    );
  }
  if (failures.length > 0) {
    if (strategy !== "hybrid" || failures.length === 2) {
      throw new RetrievalUnavailableError(strategy, failures);
    }
    console.warn("[rag:retrieval] Degraded hybrid search", failures[0]);
  }
  if (ranked.length === 0) {
    return [];
  }
  const candidates = reciprocalRankFusion(ranked).slice(
    0,
    Math.max(limit * 2, 10)
  );
  if (!useRerank) {
    return candidates.slice(0, limit);
  }
  const reranked = await timed(
    () =>
      search.rerank({
        query,
        documents: candidates,
        topK: limit,
        requireScores: minRerankScore !== null,
        signal,
      }),
    (elapsed) => {
      diagnostics.rerankMs = elapsed;
    }
  );
  signal?.throwIfAborted();
  if (reranked.some((chunk) => chunk.rerankerAttempt?.status === "failed")) {
    diagnostics.rerankError = "rerank_failed";
  }
  const relevant = applyRelevanceThreshold(reranked, minRerankScore);
  diagnostics.thresholdDropped = reranked.length - relevant.length;
  return relevant;
}
