import { tokenizeForOverlap } from "./search-text";
import type { RerankerAttempt, RerankerName } from "./types";

/**
 * Reranker — improves retrieval quality via second-stage scoring.
 *
 * Priority chain:
 *   1. Alibaba Cloud Model Studio qwen3-rerank
 *   2. Heuristic              (no API key required)
 */

const RERANK_TIMEOUT_MS = 6000;
class RerankResponseError extends Error {}

const QWEN3_RERANK_PATH = "/services/rerank/text-rerank/text-rerank";

export interface RerankDocument {
  content: string;
  chunkIndex: number;
  fileName: string;
  pageNumber?: number | null;
}

export async function rerankDocuments<T extends RerankDocument>({
  query,
  documents,
  topK = 5,
  requireScores = false,
  signal,
}: {
  signal?: AbortSignal;
  query: string;
  documents: T[];
  topK?: number;
  /** Score even when there are no more candidates than topK (thresholding). */
  requireScores?: boolean;
}): Promise<
  Array<
    T & {
      reranker: RerankerName;
      rerankerAttempt?: RerankerAttempt;
      rerankScore: number;
    }
  >
> {
  signal?.throwIfAborted();
  if (documents.length === 0) {
    return [];
  }
  const remoteConfigured = Boolean(
    process.env.ALIYUN_RERANK_API_KEY?.trim() &&
      process.env.ALIYUN_RERANK_BASE_URL?.trim()
  );
  if (documents.length <= topK && !(requireScores && remoteConfigured)) {
    return documents.slice(0, topK).map((document) => ({
      ...document,
      reranker: "identity" as const,
      rerankScore: 1,
    }));
  }

  if (remoteConfigured) {
    const timeout = AbortSignal.timeout(RERANK_TIMEOUT_MS);
    const deadline = signal ? AbortSignal.any([signal, timeout]) : timeout;
    try {
      return await rerankWithQwen3({
        query,
        documents,
        topK,
        signal: deadline,
      });
    } catch (error) {
      signal?.throwIfAborted();
      // Provider response bodies can contain the submitted query or documents.
      const failure =
        error instanceof RerankResponseError
          ? error.message
          : deadline.aborted
            ? "rerank_timeout"
            : "rerank_failed";
      console.warn("[rag:rerank] Falling back to heuristic", failure);
      return rerankWithHeuristic({
        query,
        documents,
        topK,
        rerankerAttempt: {
          reranker: "aliyun/qwen3-rerank",
          status: "failed",
          error: failure,
        },
      });
    }
  }

  console.log(
    "[Rerank] Using heuristic (set ALIYUN_RERANK_API_KEY and ALIYUN_RERANK_BASE_URL for Qwen3 reranking)"
  );
  return rerankWithHeuristic({ query, documents, topK });
}

// ─── Alibaba Cloud Model Studio qwen3-rerank ───────────────

async function rerankWithQwen3<T extends RerankDocument>({
  query,
  documents,
  topK = 5,
  signal,
}: {
  signal: AbortSignal;
  query: string;
  documents: T[];
  topK?: number;
}): Promise<
  Array<
    T & {
      reranker: RerankerName;
      rerankerAttempt: RerankerAttempt;
      rerankScore: number;
    }
  >
> {
  const baseUrl = process.env.ALIYUN_RERANK_BASE_URL?.replace(/\/$/u, "");
  const response = await fetch(`${baseUrl}${QWEN3_RERANK_PATH}`, {
    signal,
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${process.env.ALIYUN_RERANK_API_KEY}`,
    },
    body: JSON.stringify({
      model: "qwen3-rerank",
      input: {
        query,
        documents: documents.map((document) => document.content),
      },
      parameters: {
        top_n: topK,
        return_documents: false,
      },
    }),
  });

  if (!response.ok) {
    await response.body?.cancel();
    throw new RerankResponseError(`Qwen3 rerank failed: ${response.status}`);
  }

  const data = (await response.json()) as {
    output?: {
      results?: Array<{ index: number; relevance_score: number }>;
    };
  };

  signal.throwIfAborted();
  if (
    !Array.isArray(data.output?.results) ||
    data.output.results.length === 0
  ) {
    throw new RerankResponseError("Qwen3 rerank returned no results");
  }
  const results = data.output.results;

  console.log(
    `[Qwen3 Rerank] ${documents.length} docs → top ${topK}, score range: ${results[0]?.relevance_score.toFixed(3)} - ${results.at(-1)?.relevance_score.toFixed(3)}`
  );

  return results.map((result) => {
    const document = documents[result.index];
    if (
      !Number.isInteger(result.index) ||
      document === undefined ||
      !Number.isFinite(result.relevance_score)
    ) {
      throw new RerankResponseError("Qwen3 rerank returned invalid scores");
    }
    return {
      ...document,
      reranker: "aliyun/qwen3-rerank",
      rerankerAttempt: {
        reranker: "aliyun/qwen3-rerank",
        status: "succeeded",
      },
      rerankScore: result.relevance_score,
    };
  });
}

// ─── Heuristic fallback ────────────────────────────────────

function rerankWithHeuristic<T extends RerankDocument>({
  query,
  documents,
  topK = 5,
  rerankerAttempt,
}: {
  query: string;
  documents: T[];
  topK?: number;
  rerankerAttempt?: RerankerAttempt;
}): Array<
  T & {
    reranker: RerankerName;
    rerankerAttempt?: RerankerAttempt;
    rerankScore: number;
  }
> {
  const results = documents.map((doc) => ({
    ...doc,
    reranker: "heuristic" as const,
    ...(rerankerAttempt === undefined ? {} : { rerankerAttempt }),
    rerankScore: calculateRelevanceScore(query, doc.content),
  }));

  results.sort((a, b) => b.rerankScore - a.rerankScore);

  console.log(
    `[Heuristic Rerank] Top score: ${results[0]?.rerankScore.toFixed(3)}, Bottom: ${results.at(-1)?.rerankScore.toFixed(3)}`
  );

  return results.slice(0, topK);
}

export function calculateRelevanceScore(
  query: string,
  document: string
): number {
  // Shared jieba tokenizer: whitespace splitting found no words in Chinese
  const queryWords = [...new Set(tokenizeForOverlap(query))];
  const docWords = new Set(tokenizeForOverlap(document));
  const overlap = queryWords.filter((w) => docWords.has(w)).length;
  const keywordScore = overlap / Math.max(queryWords.length, 1);

  const phraseScore = document
    .toLowerCase()
    .includes(query.trim().toLowerCase())
    ? 0.5
    : 0;

  const lengthPenalty = Math.min(1, 500 / document.length);

  return keywordScore * 0.5 + phraseScore + lengthPenalty * 0.2;
}
