/**
 * Compare two retrieval reports and fail on quality regressions.
 *
 *   pnpm eval:rag:compare -- --base=old.json --candidate=new.json [--tolerance=0.02]
 *
 * Exits with code 1 when a quality metric drops by more than the tolerance,
 * so it can gate CI. Latency is printed but never fails the comparison:
 * single-run latency on small case sets is too noisy to gate on.
 */
import { readFile } from "node:fs/promises";

import type { RetrievalReport, RetrievalSummary } from "./report";

type QualityMetric = {
  key: keyof RetrievalSummary;
  label: string;
  higherIsBetter: boolean;
};

const QUALITY_METRICS: QualityMetric[] = [
  { key: "documentRecallAtK", label: "Document recall", higherIsBetter: true },
  { key: "recallAtK", label: "Evidence hit rate", higherIsBetter: true },
  {
    key: "evidenceCoverageAtK",
    label: "Evidence coverage",
    higherIsBetter: true,
  },
  {
    key: "contextPrecisionAtK",
    label: "Context precision",
    higherIsBetter: true,
  },
  { key: "mrr", label: "MRR", higherIsBetter: true },
  { key: "ndcgAtK", label: "NDCG", higherIsBetter: true },
  {
    key: "falseRetrievalRate",
    label: "False-retrieval rate",
    higherIsBetter: false,
  },
];

export type MetricComparison = {
  label: string;
  base: number | null;
  candidate: number | null;
  delta: number | null;
  regressed: boolean;
};

export function compareReports(
  base: RetrievalReport,
  candidate: RetrievalReport,
  tolerance: number
): { comparisons: MetricComparison[]; warnings: string[] } {
  for (const [name, report] of [
    ["base", base],
    ["candidate", candidate],
  ] as const) {
    // Earlier reports only recorded hard errors and lexical failures.
    const { incompleteCount, errorCount, lexicalErrorCount } = report.summary;
    if (
      incompleteCount > 0 ||
      errorCount > 0 ||
      lexicalErrorCount > 0 ||
      report.metadata.rerankerAttempts?.some(
        (attempt) => attempt.status === "failed"
      )
    ) {
      throw new Error(
        `Cannot compare ${name} report: failed or degraded retrieval`
      );
    }
  }
  const warnings: string[] = [];
  if (base.metadata.caseSetHash !== candidate.metadata.caseSetHash) {
    warnings.push(
      "Case sets differ; the reports measure different questions and are not comparable."
    );
  }
  if (base.metadata.corpusHash !== candidate.metadata.corpusHash) {
    warnings.push("Corpora differ; score changes may come from the data.");
  }
  if (base.metadata.evidenceMatcher !== candidate.metadata.evidenceMatcher) {
    warnings.push(
      "Evidence matchers differ; relevance was judged by different rules."
    );
  }

  const comparisons = QUALITY_METRICS.map(({ key, label, higherIsBetter }) => {
    const before = base.summary[key] as number | null;
    const after = candidate.summary[key] as number | null;
    const delta = before === null || after === null ? null : after - before;
    const worsening = delta === null ? 0 : higherIsBetter ? -delta : delta;
    return {
      label,
      base: before,
      candidate: after,
      delta,
      regressed: worsening > tolerance,
    };
  });
  return { comparisons, warnings };
}

function format(value: number | null): string {
  return value === null ? "—" : value.toFixed(4);
}

function optionValue(args: string[], name: string): string | undefined {
  const prefix = `--${name}=`;
  return args
    .find((argument) => argument.startsWith(prefix))
    ?.slice(prefix.length);
}

async function main(args: string[]): Promise<number> {
  const basePath = optionValue(args, "base");
  const candidatePath = optionValue(args, "candidate");
  if (basePath === undefined || candidatePath === undefined) {
    throw new Error(
      "--base=<report.json> and --candidate=<report.json> are required"
    );
  }
  const tolerance = Number(optionValue(args, "tolerance") ?? 0.02);
  if (!Number.isFinite(tolerance) || tolerance < 0) {
    throw new Error("--tolerance must be a non-negative number");
  }
  const [base, candidate] = (await Promise.all(
    [basePath, candidatePath].map(async (file) =>
      JSON.parse(await readFile(file, "utf8"))
    )
  )) as [RetrievalReport, RetrievalReport];

  const { comparisons, warnings } = compareReports(base, candidate, tolerance);
  for (const warning of warnings) {
    console.warn(`⚠️ ${warning}`);
  }
  console.log(
    "| Metric | Base | Candidate | Δ | |\n| --- | ---: | ---: | ---: | --- |"
  );
  for (const row of comparisons) {
    console.log(
      `| ${row.label} | ${format(row.base)} | ${format(row.candidate)} | ${format(row.delta)} | ${row.regressed ? "❌ regressed" : ""} |`
    );
  }
  console.log(
    `| Latency P50 ms (info) | ${base.summary.latencyP50Ms.toFixed(1)} | ${candidate.summary.latencyP50Ms.toFixed(1)} | ${(candidate.summary.latencyP50Ms - base.summary.latencyP50Ms).toFixed(1)} | |`
  );
  const regressions = comparisons.filter((row) => row.regressed);
  if (regressions.length > 0) {
    console.error(
      `${regressions.length} metric(s) regressed by more than ${tolerance}`
    );
    return 1;
  }
  return 0;
}

if (require.main === module) {
  main(process.argv.slice(2).filter((argument) => argument !== "--"))
    .then((code) => {
      process.exitCode = code;
    })
    .catch((error: unknown) => {
      console.error(error);
      process.exitCode = 1;
    });
}
