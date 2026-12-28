export type RetrievalStrategy = "vector" | "lexical" | "hybrid";
export type RemoteRerankerName = "aliyun/qwen3-rerank";
export type RerankerName = RemoteRerankerName | "heuristic" | "identity";

export type RerankerAttempt = {
  reranker: RemoteRerankerName;
  status: "failed" | "succeeded";
  error?: string;
};

export type RetrievedChunk = {
  chunkId: string;
  resourceId: string;
  content: string;
  chunkIndex: number;
  fileName: string;
  pageNumber: number | null;
  vectorDistance?: number;
  lexicalRank?: number;
  fusionScore?: number;
  rerankScore?: number;
  reranker?: RerankerName;
  rerankerAttempt?: RerankerAttempt;
};

export type VectorSearchResult = RetrievedChunk & {
  vectorDistance: number;
};

export type LexicalSearchResult = RetrievedChunk & {
  lexicalRank: number;
};

export type RankedSearchResult =
  | (VectorSearchResult & { source: "vector"; rank: number })
  | (LexicalSearchResult & { source: "lexical"; rank: number });

/**
 * Filled in by the retrieval path when a caller passes an object, so the
 * evaluation can report per-stage latency and silent branch failures.
 */
export type RetrievalDiagnostics = {
  embedMs?: number;
  vectorMs?: number;
  lexicalMs?: number;
  rerankMs?: number;
  vectorCount?: number;
  lexicalCount?: number;
  /** Stable codes, never raw query text, SQL, HTTP bodies or provider errors. */
  vectorError?: string;
  lexicalError?: string;
  rerankError?: string;
  /** Chunks removed by the minimum rerank score. */
  thresholdDropped?: number;
};

/** A failed strategy must not look like a successful search with no matches. */
export class RetrievalUnavailableError extends Error {
  readonly strategy: RetrievalStrategy;

  constructor(strategy: RetrievalStrategy, reasons: string[]) {
    super(`Retrieval unavailable (${strategy}): ${reasons.join(", ")}`);
    this.name = "RetrievalUnavailableError";
    this.strategy = strategy;
  }
}
