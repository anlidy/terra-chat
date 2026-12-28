import type {
  RerankerAttempt,
  RetrievalDiagnostics,
} from "../../lib/rag/types";
import { percentile, type RetrievalCaseResult } from "./metrics";

export type RetrievalReport = {
  metadata: {
    dataset: string;
    strategy: string;
    k: number;
    generatedAt: string;
    sourceRevision: string;
    caseSetHash: string;
    corpusHash: string;
    pipelineVersion: string;
    embeddingModel: string | null;
    rerankerAttempts: RerankerAttempt[];
    rerankers: string[];
    minRelevance: number | null;
    evidenceMatcher: string;
    /** Timed runs per case; latency is their median. */
    repeat: number;
  };
  summary: RetrievalSummary;
  thresholdSweep: ThresholdSweepRow[] | null;
  breakdowns: {
    languages: Record<string, RetrievalSummary>;
    categories: Record<string, RetrievalSummary>;
  };
  cases: RetrievalCaseResult[];
};

export type RetrievalSummary = {
  caseCount: number;
  answerableCount: number;
  unanswerableCount: number;
  errorCount: number;
  /** One count per case with a hard failure or any timed run using fallback. */
  incompleteCount: number;
  vectorErrorCount: number;
  rerankErrorCount: number;
  documentRecallAtK: number | null;
  goldDocumentCoverageAtK: number | null;
  evidenceCoverageAtK: number | null;
  contextPrecisionAtK: number | null;
  recallAtK: number | null;
  mrr: number | null;
  ndcgAtK: number | null;
  falseRetrievalRate: number | null;
  latencyP50Ms: number;
  latencyP95Ms: number;
  stageLatencyMs: Record<StageName, { p50: number; p95: number } | null>;
  /** Share of cases where the lexical branch ran but returned nothing. */
  lexicalEmptyRate: number | null;
  lexicalErrorCount: number;
};

type StageName = "embed" | "vector" | "lexical" | "rerank";

const STAGE_FIELDS: Record<StageName, keyof RetrievalDiagnostics> = {
  embed: "embedMs",
  vector: "vectorMs",
  lexical: "lexicalMs",
  rerank: "rerankMs",
};

export type ThresholdSweepRow = {
  threshold: number;
  evidenceHitRate: number | null;
  falseRetrievalRate: number | null;
  averageKeptChunks: number;
  keptChunks: number;
  relevantChunks: number;
  answerableHits: number;
  falseRetrievals: number;
};

export const SWEEP_THRESHOLDS = [
  0, 0.05, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9,
] as const;

export function latestReportFileStem(...parts: string[]): string {
  return `${parts.join("-")}-latest`;
}

type ReportOptions = {
  dataset: string;
  strategy: string;
  k: number;
  generatedAt?: string;
  sourceRevision: string;
  caseSetHash: string;
  corpusHash: string;
  pipelineVersion: string;
  embeddingModel: string | null;
  rerankerAttempts: RerankerAttempt[];
  rerankers: string[];
  minRelevance: number | null;
  evidenceMatcher: string;
  repeat: number;
};

function average(values: number[]): number | null {
  if (values.length === 0) {
    return null;
  }
  return values.reduce((total, value) => total + value, 0) / values.length;
}

function metricValues(
  results: RetrievalCaseResult[],
  metric:
    | "documentRecallAtK"
    | "goldDocumentCoverageAtK"
    | "evidenceCoverageAtK"
    | "contextPrecisionAtK"
    | "recallAtK"
    | "mrr"
    | "ndcgAtK"
): number[] {
  return results.flatMap((result) => {
    const value = result[metric];
    return value === null ? [] : [value];
  });
}

export function hasRetrievalFailure(
  diagnostics?: RetrievalDiagnostics
): boolean {
  return Boolean(
    diagnostics?.vectorError ||
      diagnostics?.lexicalError ||
      diagnostics?.rerankError
  );
}

function isIncomplete(result: RetrievalCaseResult) {
  return result.error !== undefined || hasRetrievalFailure(result.diagnostics);
}

function buildSummary(results: RetrievalCaseResult[]): RetrievalSummary {
  const answerable = results.filter((result) => result.answerable);
  const unanswerable = results.filter((result) => !result.answerable);
  const falseRetrievals = unanswerable.filter(
    (result) => result.falseRetrieval
  ).length;
  const latencies = results.map((result) => result.latencyMs);
  const lexicalRuns = results.filter(
    (result) => result.diagnostics?.lexicalCount !== undefined
  );

  return {
    caseCount: results.length,
    answerableCount: answerable.length,
    unanswerableCount: unanswerable.length,
    errorCount: results.filter((result) => result.error !== undefined).length,
    incompleteCount: results.filter(isIncomplete).length,
    vectorErrorCount: results.filter(
      (result) => result.diagnostics?.vectorError !== undefined
    ).length,
    rerankErrorCount: results.filter(
      (result) => result.diagnostics?.rerankError !== undefined
    ).length,
    documentRecallAtK: average(metricValues(answerable, "documentRecallAtK")),
    goldDocumentCoverageAtK: average(
      metricValues(answerable, "goldDocumentCoverageAtK")
    ),
    evidenceCoverageAtK: average(
      metricValues(answerable, "evidenceCoverageAtK")
    ),
    contextPrecisionAtK: average(
      metricValues(answerable, "contextPrecisionAtK")
    ),
    recallAtK: average(metricValues(answerable, "recallAtK")),
    mrr: average(metricValues(answerable, "mrr")),
    ndcgAtK: average(metricValues(answerable, "ndcgAtK")),
    falseRetrievalRate:
      unanswerable.length === 0 ? null : falseRetrievals / unanswerable.length,
    latencyP50Ms: percentile(latencies, 0.5),
    latencyP95Ms: percentile(latencies, 0.95),
    stageLatencyMs: Object.fromEntries(
      Object.entries(STAGE_FIELDS).map(([stage, field]) => {
        const values = results.flatMap((result) => {
          const value = result.diagnostics?.[field];
          return typeof value === "number" ? [value] : [];
        });
        return [
          stage,
          values.length === 0
            ? null
            : { p50: percentile(values, 0.5), p95: percentile(values, 0.95) },
        ];
      })
    ) as RetrievalSummary["stageLatencyMs"],
    lexicalEmptyRate:
      lexicalRuns.length === 0
        ? null
        : lexicalRuns.filter((result) => result.diagnostics?.lexicalCount === 0)
            .length / lexicalRuns.length,
    lexicalErrorCount: results.filter(
      (result) => result.diagnostics?.lexicalError !== undefined
    ).length,
  };
}

/**
 * Replay the top-k list of every case under candidate rerank thresholds.
 * Only meaningful when the run used the remote reranker on every case and no
 * threshold was applied during retrieval (otherwise low scores are missing).
 */
export function buildThresholdSweep(
  results: RetrievalCaseResult[],
  minRelevance: number | null
): ThresholdSweepRow[] | null {
  const scored = results.filter((result) => result.topResults.length > 0);
  const remoteOnly =
    scored.length > 0 &&
    scored.every((result) =>
      result.topResults.every(
        (item) =>
          item.reranker === "aliyun/qwen3-rerank" &&
          item.rerankScore !== undefined
      )
    );
  if (!remoteOnly || minRelevance !== null || results.some(isIncomplete)) {
    return null;
  }

  const answerable = results.filter((result) => result.answerable);
  const unanswerable = results.filter((result) => !result.answerable);
  return SWEEP_THRESHOLDS.map((threshold) => {
    const kept = (result: RetrievalCaseResult) =>
      result.topResults.filter((item) => (item.rerankScore ?? 0) >= threshold);
    const retained = results.flatMap(kept);
    const answerableHits = answerable.filter((result) =>
      kept(result).some((item) => item.relevant)
    ).length;
    const falseRetrievals = unanswerable.filter(
      (result) => kept(result).length > 0
    ).length;
    return {
      threshold,
      keptChunks: retained.length,
      relevantChunks: retained.filter((item) => item.relevant).length,
      answerableHits,
      falseRetrievals,
      evidenceHitRate: answerable.length
        ? answerableHits / answerable.length
        : null,
      falseRetrievalRate: unanswerable.length
        ? falseRetrievals / unanswerable.length
        : null,
      averageKeptChunks: retained.length / results.length,
    };
  });
}

function buildBreakdown(
  results: RetrievalCaseResult[],
  key: "category" | "language"
): Record<string, RetrievalSummary> {
  const values = [...new Set(results.map((result) => result[key]))].toSorted();
  return Object.fromEntries(
    values.map((value) => [
      value,
      buildSummary(results.filter((result) => result[key] === value)),
    ])
  );
}

export function buildRetrievalReport(
  results: RetrievalCaseResult[],
  options: ReportOptions
): RetrievalReport {
  return {
    metadata: {
      dataset: options.dataset,
      strategy: options.strategy,
      k: options.k,
      generatedAt: options.generatedAt ?? new Date().toISOString(),
      sourceRevision: options.sourceRevision,
      caseSetHash: options.caseSetHash,
      corpusHash: options.corpusHash,
      pipelineVersion: options.pipelineVersion,
      embeddingModel: options.embeddingModel,
      rerankerAttempts: options.rerankerAttempts,
      rerankers: options.rerankers,
      minRelevance: options.minRelevance,
      evidenceMatcher: options.evidenceMatcher,
      repeat: options.repeat,
    },
    summary: buildSummary(results),
    thresholdSweep: buildThresholdSweep(results, options.minRelevance),
    breakdowns: {
      languages: buildBreakdown(results, "language"),
      categories: buildBreakdown(results, "category"),
    },
    cases: results,
  };
}

function renderBreakdown(
  summaries: Record<string, RetrievalSummary>,
  k: number
): string {
  const rows = Object.entries(summaries)
    .map(
      ([name, summary]) =>
        `| ${escapeTableCell(name)} | ${summary.caseCount} | ${formatMetric(summary.documentRecallAtK)} | ${formatMetric(summary.recallAtK)} | ${formatMetric(summary.evidenceCoverageAtK)} | ${formatMetric(summary.contextPrecisionAtK)} | ${formatMetric(summary.falseRetrievalRate)} | ${summary.latencyP95Ms.toFixed(2)} |`
    )
    .join("\n");
  return `| Slice | Cases | Document recall@${k} | Evidence hit@${k} | Evidence coverage@${k} | Context precision@${k} | False-retrieval | P95 ms |\n| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |\n${rows}`;
}

function renderSampleWarning(summary: RetrievalSummary): string {
  const warnings = [
    summary.caseCount < 20
      ? `> ⚠️ ${summary.caseCount} cases: P95 is the slowest single case; compare latency across runs with care.`
      : undefined,
    summary.incompleteCount > 0
      ? `> ⚠️ ${summary.incompleteCount} cases failed or degraded. This report is not a valid baseline.`
      : undefined,
    summary.vectorErrorCount > 0
      ? `> ⚠️ The vector branch failed on ${summary.vectorErrorCount} cases (including embedding failures).`
      : undefined,
    summary.lexicalErrorCount > 0
      ? `> ⚠️ The lexical branch failed on ${summary.lexicalErrorCount} cases.`
      : undefined,
  ].filter((warning) => warning !== undefined);
  return warnings.length === 0 ? "" : `\n${warnings.join("\n")}\n`;
}

function renderStageLatency(summary: RetrievalSummary): string {
  const rows = Object.entries(summary.stageLatencyMs)
    .map(([stage, latency]) =>
      latency === null
        ? `| ${stage} | — | — |`
        : `| ${stage} | ${latency.p50.toFixed(2)} | ${latency.p95.toFixed(2)} |`
    )
    .join("\n");
  return `| Stage | P50 ms | P95 ms |\n| --- | ---: | ---: |\n${rows}`;
}

function renderThresholdSweep(rows: ThresholdSweepRow[] | null): string {
  if (rows === null) {
    return "Requires complete retrieval, remote reranker scores and no threshold during retrieval.";
  }
  const body = rows
    .map(
      (row) =>
        `| ${row.threshold.toFixed(2)} | ${formatMetric(row.evidenceHitRate)} | ${formatMetric(row.falseRetrievalRate)} | ${row.averageKeptChunks.toFixed(2)} |`
    )
    .join("\n");
  return `Pick the threshold that removes false retrievals with the smallest loss of evidence hits, then set RAG_MIN_RERANK_SCORE.\n\n| Min score | Evidence hit rate | False-retrieval rate | Avg chunks kept |\n| ---: | ---: | ---: | ---: |\n${body}`;
}

function formatMetric(value: number | null): string {
  return value === null ? "—" : value.toFixed(4);
}

function escapeTableCell(value: string): string {
  return value.replaceAll("|", "\\|").replaceAll("\n", " ");
}

function formatRerankerAttempts(attempts: RerankerAttempt[]): string {
  if (attempts.length === 0) {
    return "not invoked";
  }

  return attempts
    .map((attempt) =>
      attempt.error === undefined
        ? `${attempt.reranker}: ${attempt.status}`
        : `${attempt.reranker}: ${attempt.status} (${attempt.error})`
    )
    .join("; ");
}

function formatTopResults(result: RetrievalCaseResult): string {
  if (result.topResults.length === 0) {
    return "—";
  }

  return result.topResults
    .map((item) => {
      const scores = [
        item.vectorDistance === undefined
          ? undefined
          : `vectorDistance=${item.vectorDistance.toFixed(4)}`,
        item.lexicalRank === undefined
          ? undefined
          : `lexicalRank=${item.lexicalRank.toFixed(4)}`,
        item.fusionScore === undefined
          ? undefined
          : `fusionScore=${item.fusionScore.toFixed(4)}`,
        item.rerankScore === undefined
          ? undefined
          : `rerankScore=${item.rerankScore.toFixed(4)}`,
        item.reranker === undefined ? undefined : `reranker=${item.reranker}`,
      ].filter((value) => value !== undefined);
      const location = `${item.rank}:${item.fileName}#page=${item.pageNumber ?? "unknown"}`;
      return scores.length === 0
        ? location
        : `${location} (${scores.join(", ")})`;
    })
    .join("<br>");
}

export function renderMarkdownReport(report: RetrievalReport): string {
  const { metadata, summary } = report;
  const failedCases = report.cases.filter(
    (result) =>
      result.error !== undefined ||
      (result.answerable && result.recallAtK === 0) ||
      result.falseRetrieval
  );
  const failureRows =
    failedCases.length === 0
      ? "| — | — | — | — |"
      : failedCases
          .map((result) => {
            const reason =
              result.error ??
              (result.falseRetrieval
                ? "false-retrieval"
                : `no relevant result in top ${metadata.k}`);
            return `| ${escapeTableCell(result.caseId)} | ${escapeTableCell(result.query)} | ${escapeTableCell(reason)} | ${escapeTableCell(formatTopResults(result))} |`;
          })
          .join("\n");

  return `# RAG Retrieval Report

- Dataset: ${metadata.dataset}
- Strategy: ${metadata.strategy}
- Generated: ${metadata.generatedAt}
- Source revision: ${metadata.sourceRevision}
- Case set hash: ${metadata.caseSetHash}
- Corpus hash: ${metadata.corpusHash}
- Pipeline version: ${metadata.pipelineVersion}
- Embedding model: ${metadata.embeddingModel ?? "not used"}
- Rerankers: ${metadata.rerankers.join(", ")}
- Reranker attempts: ${formatRerankerAttempts(metadata.rerankerAttempts)}
- Minimum relevance: ${metadata.minRelevance ?? "disabled"}
- Evidence matcher: ${metadata.evidenceMatcher}
- Timed runs per case: ${metadata.repeat} (latency = median)

| Metric | Value |
| --- | ---: |
| Cases | ${summary.caseCount} |
| Answerable cases | ${summary.answerableCount} |
| Unanswerable cases | ${summary.unanswerableCount} |
| Errors | ${summary.errorCount} |
| Failed or degraded cases | ${summary.incompleteCount} |
| Vector branch errors (including embedding) | ${summary.vectorErrorCount} |
| Reranker errors | ${summary.rerankErrorCount} |
| Document recall@${metadata.k} | ${formatMetric(summary.documentRecallAtK)} |
| Gold-document coverage@${metadata.k} | ${formatMetric(summary.goldDocumentCoverageAtK)} |
| Evidence hit rate@${metadata.k} (Recall@${metadata.k}) | ${formatMetric(summary.recallAtK)} |
| Evidence coverage@${metadata.k} | ${formatMetric(summary.evidenceCoverageAtK)} |
| Context precision@${metadata.k} | ${formatMetric(summary.contextPrecisionAtK)} |
| MRR | ${formatMetric(summary.mrr)} |
| NDCG@${metadata.k} | ${formatMetric(summary.ndcgAtK)} |
| False-retrieval rate | ${formatMetric(summary.falseRetrievalRate)} |
| Latency P50 (ms) | ${summary.latencyP50Ms.toFixed(2)} |
| Latency P95 (ms) | ${summary.latencyP95Ms.toFixed(2)} |
| Lexical branch empty | ${formatMetric(summary.lexicalEmptyRate)} |
| Lexical branch errors | ${summary.lexicalErrorCount} |
${renderSampleWarning(summary)}
## Latency by Stage

${renderStageLatency(summary)}

## Rerank Threshold Sweep

${renderThresholdSweep(report.thresholdSweep)}

## Breakdown by Language

${renderBreakdown(report.breakdowns.languages, metadata.k)}

## Breakdown by Category

${renderBreakdown(report.breakdowns.categories, metadata.k)}

## Failed Cases

| Case | Query | Reason | Top results |
| --- | --- | --- | --- |
${failureRows}
`;
}
