// v2: per-page parsing with page numbers, jieba-segmented searchText
export const RAG_PIPELINE_VERSION = "chat-rag-v2";
export const RAG_EMBEDDING_MODEL = "embedding-3";
export const RAG_EMBEDDING_DIMENSIONS = 1024;

/**
 * Minimum Qwen3 rerank relevance score (0-1) a chunk needs to be returned.
 * Unset disables the threshold. Calibrate it with the evaluation report's
 * threshold sweep before enabling it.
 */
export function resolveMinRerankScore(
  value = process.env.RAG_MIN_RERANK_SCORE
): number | null {
  if (value === undefined || value.trim() === "") {
    return null;
  }
  const score = Number(value);
  if (!Number.isFinite(score) || score < 0 || score > 1) {
    throw new Error("RAG_MIN_RERANK_SCORE must be a number between 0 and 1");
  }
  return score;
}
