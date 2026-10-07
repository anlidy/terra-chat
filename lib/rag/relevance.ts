import type { RerankerName } from "./types";

/**
 * Drop chunks whose rerank score is below the threshold, so a question the
 * knowledge base cannot answer gets no context instead of the five nearest
 * but unrelated chunks.
 *
 * Only the remote reranker produces calibrated 0-1 relevance scores. When the
 * heuristic fallback or the identity pass-through was used, the scores mean
 * nothing on that scale, so the chunks are kept unfiltered.
 */
export function applyRelevanceThreshold<
  T extends { reranker?: RerankerName; rerankScore?: number },
>(chunks: T[], minScore: number | null): T[] {
  if (minScore === null) {
    return chunks;
  }
  return chunks.filter(
    (chunk) =>
      chunk.reranker !== "aliyun/qwen3-rerank" ||
      (chunk.rerankScore ?? 0) >= minScore
  );
}
