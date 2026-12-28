import assert from "node:assert/strict";
import test from "node:test";

import type { RetrievalCaseResult } from "../src/metrics";
import { replayThresholds } from "../src/replay-thresholds";
import {
  buildRetrievalReport,
  buildThresholdSweep,
  latestReportFileStem,
  renderMarkdownReport,
} from "../src/report";

const results: RetrievalCaseResult[] = [
  {
    caseId: "hit",
    query: "hit query",
    category: "fact",
    language: "en",
    answerable: true,
    documentRecallAtK: 1,
    goldDocumentCoverageAtK: 1,
    evidenceCoverageAtK: 1,
    contextPrecisionAtK: 1,
    recallAtK: 1,
    mrr: 1,
    ndcgAtK: 1,
    falseRetrieval: false,
    latencyMs: 10,
    retrievedCount: 1,
    relevantRanks: [1],
    topResults: [],
  },
  {
    caseId: "miss",
    query: "miss query",
    category: "summary",
    language: "zh",
    answerable: true,
    documentRecallAtK: 0,
    goldDocumentCoverageAtK: 0,
    evidenceCoverageAtK: 0,
    contextPrecisionAtK: 0,
    recallAtK: 0,
    mrr: 0,
    ndcgAtK: 0,
    falseRetrieval: false,
    latencyMs: 20,
    retrievedCount: 1,
    relevantRanks: [],
    topResults: [
      {
        rank: 1,
        chunkId: "wrong-chunk",
        resourceId: "wrong-resource",
        fileName: "wrong.pdf",
        pageNumber: 7,
        contentPreview: "wrong evidence",
        relevant: false,
        vectorDistance: 0.42,
      },
    ],
  },
  {
    caseId: "false-retrieval",
    query: "unknown query",
    category: "unanswerable",
    language: "zh",
    answerable: false,
    documentRecallAtK: null,
    goldDocumentCoverageAtK: null,
    evidenceCoverageAtK: null,
    contextPrecisionAtK: null,
    recallAtK: null,
    mrr: null,
    ndcgAtK: null,
    falseRetrieval: true,
    latencyMs: 30,
    retrievedCount: 1,
    relevantRanks: [],
    topResults: [],
  },
];

test("latestReportFileStem produces stable overwrite targets", () => {
  assert.equal(latestReportFileStem("smoke"), "smoke-latest");
  assert.equal(
    latestReportFileStem("financebench-quick", "hybrid-rerank"),
    "financebench-quick-hybrid-rerank-latest"
  );
  assert.equal(
    latestReportFileStem("project-scenarios", "answer"),
    "project-scenarios-answer-latest"
  );
});

test("buildRetrievalReport keeps answerable and unanswerable denominators separate", () => {
  const report = buildRetrievalReport(results, {
    dataset: "smoke",
    strategy: "fixture",
    k: 5,
    generatedAt: "2026-07-19T00:00:00.000Z",
    sourceRevision: "abc123",
    caseSetHash: "sha256:cases",
    corpusHash: "sha256:corpus",
    pipelineVersion: "smoke-v1",
    embeddingModel: null,
    rerankerAttempts: [],
    rerankers: ["fixture"],
    minRelevance: null,
    evidenceMatcher: "test-matcher",
    repeat: 1,
  });

  assert.equal(report.summary.caseCount, 3);
  assert.equal(report.summary.answerableCount, 2);
  assert.equal(report.summary.unanswerableCount, 1);
  assert.equal(report.summary.recallAtK, 0.5);
  assert.equal(report.summary.documentRecallAtK, 0.5);
  assert.equal(report.summary.goldDocumentCoverageAtK, 0.5);
  assert.equal(report.summary.evidenceCoverageAtK, 0.5);
  assert.equal(report.summary.contextPrecisionAtK, 0.5);
  assert.equal(report.summary.mrr, 0.5);
  assert.equal(report.summary.ndcgAtK, 0.5);
  assert.equal(report.summary.falseRetrievalRate, 1);
  assert.equal(report.summary.latencyP50Ms, 20);
  assert.equal(report.summary.latencyP95Ms, 30);
  assert.equal(report.breakdowns.languages.en?.caseCount, 1);
  assert.equal(report.breakdowns.languages.zh?.caseCount, 2);
  assert.equal(report.breakdowns.categories.fact?.recallAtK, 1);
  assert.equal(report.breakdowns.categories.summary?.recallAtK, 0);
  assert.equal(report.breakdowns.categories.fact?.falseRetrievalRate, null);
  assert.equal(report.breakdowns.categories.unanswerable?.recallAtK, null);
});

test("renderMarkdownReport includes metrics and failed cases", () => {
  const report = buildRetrievalReport(results, {
    dataset: "smoke",
    strategy: "fixture",
    k: 5,
    generatedAt: "2026-07-19T00:00:00.000Z",
    sourceRevision: "abc123",
    caseSetHash: "sha256:cases",
    corpusHash: "sha256:corpus",
    pipelineVersion: "smoke-v1",
    embeddingModel: null,
    rerankerAttempts: [
      {
        reranker: "aliyun/qwen3-rerank",
        status: "failed",
        error: "Qwen3 rerank failed: 401",
      },
    ],
    rerankers: ["fixture"],
    minRelevance: null,
    evidenceMatcher: "test-matcher",
    repeat: 1,
  });
  const markdown = renderMarkdownReport(report);

  assert.equal(report.metadata.sourceRevision, "abc123");
  assert.equal(report.metadata.corpusHash, "sha256:corpus");
  assert.match(markdown, /Source revision: abc123/);
  assert.match(markdown, /Corpus hash: sha256:corpus/);
  assert.match(markdown, /Rerankers: fixture/);
  assert.match(
    markdown,
    /Reranker attempts: aliyun\/qwen3-rerank: failed \(Qwen3 rerank failed: 401\)/u
  );
  assert.match(markdown, /Minimum relevance: disabled/);
  assert.match(markdown, /Recall@5/);
  assert.match(markdown, /Document recall@5/);
  assert.match(markdown, /Evidence coverage@5/);
  assert.match(markdown, /Context precision@5/);
  assert.match(markdown, /Breakdown by Language/);
  assert.match(markdown, /Breakdown by Category/);
  assert.match(markdown, /NDCG@5/);
  assert.match(markdown, /P95/);
  assert.match(markdown, /miss query/);
  assert.match(markdown, /wrong\.pdf#page=7/);
  assert.match(markdown, /vectorDistance=0\.4200/);
  assert.match(markdown, /false-retrieval/);
});

const scored = (
  caseId: string,
  answerable: boolean,
  items: [number, boolean][]
): RetrievalCaseResult => ({
  ...results[0],
  caseId,
  answerable,
  topResults: items.map(([rerankScore, relevant], index) => ({
    rank: index + 1,
    chunkId: `${caseId}-${index}`,
    resourceId: "resource",
    fileName: "doc.txt",
    pageNumber: null,
    contentPreview: "",
    relevant,
    reranker: "aliyun/qwen3-rerank" as const,
    rerankScore,
  })),
});

test("threshold sweep replays remote rerank scores", () => {
  const sweep = buildThresholdSweep(
    [
      scored("answerable", true, [
        [0.9, true],
        [0.2, false],
      ]),
      scored("unanswerable", false, [[0.15, false]]),
    ],
    null
  );
  const at = (threshold: number) =>
    sweep?.find((row) => row.threshold === threshold);

  assert.equal(at(0)?.falseRetrievalRate, 1);
  assert.equal(at(0.2)?.falseRetrievalRate, 0);
  assert.equal(at(0.2)?.evidenceHitRate, 1);
  assert.equal(at(0.9)?.evidenceHitRate, 1);
  assert.equal(at(0.2)?.averageKeptChunks, 1);
});

test("threshold sweep is unavailable for heuristic scores or thresholded runs", () => {
  const heuristic = {
    ...results[1],
    topResults: results[1].topResults.map((item) => ({
      ...item,
      reranker: "heuristic" as const,
      rerankScore: 0.5,
    })),
  };
  assert.equal(buildThresholdSweep([heuristic], null), null);
  assert.equal(
    buildThresholdSweep([scored("a", true, [[0.9, true]])], 0.3),
    null
  );
});

test("summary reports stage latency and an empty lexical branch", () => {
  const report = buildRetrievalReport(
    [
      {
        ...results[0],
        diagnostics: { embedMs: 100, lexicalMs: 5, lexicalCount: 0 },
      },
      {
        ...results[1],
        diagnostics: {
          embedMs: 300,
          lexicalMs: 7,
          lexicalCount: 3,
          lexicalError: "lexical_failed",
          vectorError: "embedding_timeout",
          rerankError: "rerank_failed",
        },
      },
    ],
    {
      dataset: "smoke",
      strategy: "hybrid",
      k: 5,
      sourceRevision: "abc",
      caseSetHash: "c",
      corpusHash: "d",
      pipelineVersion: "v",
      embeddingModel: null,
      rerankerAttempts: [],
      rerankers: ["disabled"],
      minRelevance: null,
      evidenceMatcher: "test-matcher",
      repeat: 3,
    }
  );

  assert.deepEqual(report.summary.stageLatencyMs.embed, { p50: 100, p95: 300 });
  assert.equal(report.summary.stageLatencyMs.rerank, null);
  assert.equal(report.summary.lexicalEmptyRate, 0.5);
  assert.equal(report.summary.lexicalErrorCount, 1);
  assert.equal(report.summary.errorCount, 0);
  assert.equal(report.summary.vectorErrorCount, 1);
  assert.equal(report.summary.rerankErrorCount, 1);
  assert.equal(report.summary.incompleteCount, 1);
  const markdown = renderMarkdownReport(report);
  assert.match(markdown, /P95 is the slowest single case/u);
  assert.match(markdown, /lexical branch failed on 1 cases/u);
  assert.match(markdown, /vector branch failed on 1 cases/u);
  assert.match(markdown, /not a valid baseline/u);
  assert.match(markdown, /Timed runs per case: 3/u);
});

test("degraded runs cannot be used for threshold calibration", () => {
  const hit = scored("a", true, [[0.75, true]]);
  assert.equal(
    buildThresholdSweep(
      [{ ...hit, diagnostics: { vectorError: "embedding_timeout" } }],
      null
    ),
    null
  );
  assert.equal(
    buildThresholdSweep([{ ...hit, error: "unavailable" }], null),
    null
  );
});

test("replay pools question counts and refuses incompatible or filtered inputs", () => {
  const report = (dataset: string, cases: RetrievalCaseResult[]) =>
    buildRetrievalReport(cases, {
      dataset,
      strategy: "hybrid-rerank",
      k: 5,
      generatedAt: "2026-10-07T00:00:00.000Z",
      sourceRevision: "revision",
      caseSetHash: dataset,
      corpusHash: dataset,
      pipelineVersion: "v2",
      embeddingModel: null,
      rerankerAttempts: [],
      rerankers: ["aliyun/qwen3-rerank"],
      minRelevance: null,
      evidenceMatcher: "test",
      repeat: 1,
    });
  const a = report("a", [scored("one", true, [[0.5, true]])]);
  const b = report("b", [
    scored("two", true, [[0.2, true]]),
    scored("three", false, [[0.7, false]]),
    scored("four", true, [[0.4, false]]),
  ]);
  const rows = replayThresholds([a, b]);
  assert.deepEqual(
    rows.find((row) => row.threshold === 0.5),
    {
      threshold: 0.5,
      kept: 2,
      relevant: 1,
      hits: 1,
      answerable: 3,
      falseRetrievals: 1,
      unanswerable: 1,
    }
  );
  assert.throws(() => replayThresholds([a, a]), /Duplicate/);
  assert.throws(
    () => replayThresholds([a, { ...b, metadata: { ...b.metadata, k: 3 } }]),
    /Incompatible/
  );
  assert.throws(
    () =>
      replayThresholds([
        { ...a, metadata: { ...a.metadata, minRelevance: 0.2 } },
      ]),
    /unfiltered/
  );
  assert.throws(() => replayThresholds([{ ...a, cases: [] }]), /complete/);
});
