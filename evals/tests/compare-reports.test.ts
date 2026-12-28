import assert from "node:assert/strict";
import test from "node:test";

import { compareReports } from "../src/compare-reports";
import type { RetrievalReport } from "../src/report";

function report(
  summary: Partial<RetrievalReport["summary"]>,
  metadata: Partial<RetrievalReport["metadata"]> = {}
): RetrievalReport {
  return {
    metadata: {
      caseSetHash: "cases",
      corpusHash: "corpus",
      evidenceMatcher: "fuzzy-v1",
      ...metadata,
    },
    summary: {
      documentRecallAtK: 1,
      recallAtK: 0.8,
      evidenceCoverageAtK: 0.7,
      contextPrecisionAtK: 0.4,
      mrr: 0.75,
      ndcgAtK: 0.8,
      falseRetrievalRate: 0.5,
      latencyP50Ms: 100,
      ...summary,
    },
  } as RetrievalReport;
}

test("a drop beyond the tolerance is a regression", () => {
  const { comparisons } = compareReports(
    report({}),
    report({ mrr: 0.7 }),
    0.02
  );
  assert.equal(comparisons.find((row) => row.label === "MRR")?.regressed, true);
});

test("small drops and improvements pass", () => {
  const { comparisons } = compareReports(
    report({}),
    report({ mrr: 0.74, recallAtK: 0.9 }),
    0.02
  );
  assert.equal(
    comparisons.some((row) => row.regressed),
    false
  );
});

test("a higher false-retrieval rate is a regression", () => {
  const { comparisons } = compareReports(
    report({}),
    report({ falseRetrievalRate: 0.8 }),
    0.02
  );
  assert.equal(
    comparisons.find((row) => row.label === "False-retrieval rate")?.regressed,
    true
  );
});

test("comparisons across different case sets are flagged", () => {
  const { warnings } = compareReports(
    report({}),
    report({}, { caseSetHash: "other" }),
    0.02
  );
  assert.match(warnings[0] ?? "", /not comparable/u);
});

test("degraded or failed reports are rejected on either side of a comparison", () => {
  for (const failed of [
    report({ incompleteCount: 1 }),
    report({ lexicalErrorCount: 1 }),
    report({ errorCount: 1 }),
    report(
      {},
      {
        rerankerAttempts: [
          { status: "failed", reranker: "aliyun/qwen3-rerank" },
        ],
      }
    ),
  ]) {
    assert.throws(
      () => compareReports(failed, report({}), 0.02),
      /Cannot compare base/u
    );
    assert.throws(
      () => compareReports(report({}), failed, 0.02),
      /Cannot compare candidate/u
    );
  }
});
