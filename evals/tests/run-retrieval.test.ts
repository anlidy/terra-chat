import assert from "node:assert/strict";
import test from "node:test";

import { mergeDiagnostics, offsetEvidencePages } from "../src/run-retrieval";

test("diagnostics keep stage medians across repeated runs", () => {
  assert.deepEqual(
    mergeDiagnostics([
      { embedMs: 300, vectorMs: 10, vectorCount: 20, lexicalCount: 0 },
      { embedMs: 100, vectorMs: 30, vectorCount: 20, lexicalCount: 0 },
      { embedMs: 200, vectorMs: 20, vectorCount: 20, lexicalCount: 0 },
    ]),
    { embedMs: 200, vectorMs: 20, vectorCount: 20, lexicalCount: 0 }
  );
  assert.deepEqual(mergeDiagnostics([]), {});
});

test("zero-based gold pages are shifted to the parser's 1-based pages", () => {
  const evalCase = {
    id: "fb",
    query: "q",
    expectedAnswer: "a",
    relevantDocumentIds: ["doc"],
    evidenceTexts: [],
    evidencePages: [0, 39],
    category: "fact",
    language: "en" as const,
    answerable: true,
  };
  assert.deepEqual(offsetEvidencePages(evalCase, 1).evidencePages, [1, 40]);
  assert.equal(offsetEvidencePages(evalCase, 0), evalCase);
});

test("diagnostics keep first-run counts and expose failures from any timed run", () => {
  assert.deepEqual(
    mergeDiagnostics([
      { vectorCount: 8, lexicalCount: 0 },
      { vectorError: "embedding_timeout", lexicalCount: 1 },
      { lexicalError: "lexical_failed", rerankError: "rerank_failed" },
    ]),
    {
      vectorCount: 8,
      lexicalCount: 0,
      vectorError: "embedding_timeout",
      lexicalError: "lexical_failed",
      rerankError: "rerank_failed",
    }
  );
});
