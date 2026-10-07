import assert from "node:assert/strict";
import test from "node:test";

import { resolveMinRerankScore } from "./config";
import { applyRelevanceThreshold } from "./relevance";

const remote = (rerankScore: number) => ({
  reranker: "aliyun/qwen3-rerank" as const,
  rerankScore,
});

test("no threshold keeps every chunk", () => {
  const chunks = [remote(0.9), remote(0.01)];
  assert.deepEqual(applyRelevanceThreshold(chunks, null), chunks);
});

test("remote scores below the threshold are dropped", () => {
  assert.deepEqual(
    applyRelevanceThreshold([remote(0.9), remote(0.3), remote(0.29)], 0.3),
    [remote(0.9), remote(0.3)]
  );
});

test("an unanswerable question can end up with no context at all", () => {
  assert.deepEqual(
    applyRelevanceThreshold([remote(0.05), remote(0.02)], 0.3),
    []
  );
});

test("uncalibrated heuristic and identity scores are never filtered", () => {
  const chunks = [
    { reranker: "heuristic" as const, rerankScore: 0.01 },
    { reranker: "identity" as const, rerankScore: 1 },
  ];
  assert.deepEqual(applyRelevanceThreshold(chunks, 0.5), chunks);
});

test("the threshold setting is validated", () => {
  assert.equal(resolveMinRerankScore(undefined), null);
  assert.equal(resolveMinRerankScore(""), null);
  assert.equal(resolveMinRerankScore("0.35"), 0.35);
  assert.throws(() => resolveMinRerankScore("1.5"), /between 0 and 1/);
  assert.throws(() => resolveMinRerankScore("high"), /between 0 and 1/);
});
