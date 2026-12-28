import { readFile } from "node:fs/promises";
import { buildThresholdSweep, type RetrievalReport } from "./report";

const sharedFields = [
  "sourceRevision",
  "strategy",
  "k",
  "embeddingModel",
  "pipelineVersion",
  "evidenceMatcher",
] as const;

// Recompute from individual questions. Averaging per-dataset percentages gives
// a five-question set the same weight as a ten-question set.
export function replayThresholds(reports: RetrievalReport[]) {
  const base = reports[0]?.metadata;
  if (!base) {
    throw new Error("Pass one or more unfiltered retrieval reports.");
  }
  const seen = new Set<string>();
  for (const { metadata, cases, summary } of reports) {
    if (seen.has(metadata.dataset)) {
      throw new Error("Duplicate dataset.");
    }
    seen.add(metadata.dataset);
    if (
      sharedFields.some(
        (key) => metadata[key] === undefined || metadata[key] !== base[key]
      )
    ) {
      throw new Error("Incompatible report settings.");
    }
    if (
      metadata.minRelevance !== null ||
      !cases.length ||
      cases.length !== summary.caseCount ||
      new Set(cases.map((item) => item.caseId)).size !== cases.length ||
      (summary.incompleteCount ?? 0) > 0 ||
      cases.some(
        (item) =>
          typeof item.answerable !== "boolean" ||
          item.retrievedCount !== item.topResults.length ||
          item.retrievedCount > metadata.k ||
          item.topResults.some(
            (hit) =>
              typeof hit.relevant !== "boolean" ||
              !Number.isFinite(hit.rerankScore)
          )
      ) ||
      !buildThresholdSweep(cases, null)
    ) {
      throw new Error("Need complete, unfiltered remote rerank results.");
    }
  }
  const questions = reports.flatMap((report) => report.cases);
  const answerable = questions.filter((q) => q.answerable).length;
  const unanswerable = questions.length - answerable;
  const rows = buildThresholdSweep(questions, null);
  if (!rows) {
    throw new Error("Cannot replay these reports.");
  }
  return rows.map((row) => ({
    threshold: row.threshold,
    kept: row.keptChunks,
    relevant: row.relevantChunks,
    hits: row.answerableHits,
    answerable,
    falseRetrievals: row.falseRetrievals,
    unanswerable,
  }));
}

if (require.main === module) {
  const paths = process.argv.slice(2).filter((arg) => arg !== "--");
  Promise.all(
    paths.map(
      async (path) =>
        JSON.parse(await readFile(path, "utf8")) as RetrievalReport
    )
  )
    .then((reports) => console.table(replayThresholds(reports)))
    .catch((error: unknown) => {
      console.error(error instanceof Error ? error.message : "Replay failed.");
      process.exitCode = 1;
    });
}
