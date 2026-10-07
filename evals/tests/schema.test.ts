import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { parseRetrievalRunConfig } from "../src/run-retrieval";
import { evalRetrievedChunkSchema, parseEvalCases } from "../src/schema";

const answerableCase = {
  id: "answerable-1",
  query: "  What is the refund period?  ",
  expectedAnswer: "Refunds are available within 30 days.",
  relevantDocumentIds: ["refund-policy"],
  evidenceTexts: ["Customers may request a refund within 30 days."],
  evidencePages: [2],
  category: "policy",
  language: "en",
  answerable: true,
};

const unanswerableCase = {
  id: "unanswerable-1",
  query: "Who founded the company?",
  expectedAnswer: "",
  relevantDocumentIds: [],
  evidenceTexts: [],
  evidencePages: [],
  category: "out-of-scope",
  language: "en",
  answerable: false,
};

test("parseEvalCases accepts answerable and unanswerable cases", () => {
  const parsed = parseEvalCases([answerableCase, unanswerableCase]);

  assert.equal(parsed.length, 2);
  assert.equal(parsed[0]?.query, "What is the refund period?");
  assert.deepEqual(parsed[1], unanswerableCase);
});

test("project scenarios cover the required languages and categories", async () => {
  const contents = await readFile("evals/fixtures/project/cases.jsonl", "utf8");
  const parsed = parseEvalCases(
    contents
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as unknown)
  );

  assert.equal(parsed.length, 10);
  assert.deepEqual(
    new Set(parsed.map((evalCase) => evalCase.language)),
    new Set(["en", "zh"])
  );
  assert.deepEqual(
    new Set(parsed.map((evalCase) => evalCase.category)),
    new Set([
      "fact",
      "summary",
      "multi-document-comparison",
      "table",
      "slides",
      "unanswerable",
    ])
  );
});

test("parseEvalCases rejects duplicate IDs", () => {
  assert.throws(
    () =>
      parseEvalCases([
        answerableCase,
        { ...unanswerableCase, id: answerableCase.id },
      ]),
    new Error("Duplicate evaluation case id: answerable-1")
  );
});

test("evalRetrievedChunkSchema rejects empty required metadata fields", () => {
  const validChunk = {
    chunkId: "chunk-1",
    resourceId: "resource-1",
    content: "Refunds are available within 30 days.",
    chunkIndex: 0,
    fileName: "refund-policy.pdf",
    pageNumber: 2,
  };

  const validationResults = ["chunkId", "resourceId", "fileName"].map(
    (field) =>
      evalRetrievedChunkSchema.safeParse({
        ...validChunk,
        [field]: "",
      }).success
  );

  assert.deepEqual(validationResults, [false, false, false]);
});

test("evalRetrievedChunkSchema preserves retrieval diagnostics", () => {
  const parsed = evalRetrievedChunkSchema.parse({
    chunkId: "chunk-1",
    resourceId: "resource-1",
    content: "Refunds are available within 30 days.",
    chunkIndex: 0,
    fileName: "refund-policy.pdf",
    pageNumber: 2,
    vectorDistance: 0.25,
    lexicalRank: 0.5,
    fusionScore: 0.75,
    rerankScore: 0.9,
    reranker: "aliyun/qwen3-rerank",
    rerankerAttempt: {
      reranker: "aliyun/qwen3-rerank",
      status: "succeeded",
    },
  });

  assert.deepEqual(parsed, {
    chunkId: "chunk-1",
    resourceId: "resource-1",
    content: "Refunds are available within 30 days.",
    chunkIndex: 0,
    fileName: "refund-policy.pdf",
    pageNumber: 2,
    vectorDistance: 0.25,
    lexicalRank: 0.5,
    fusionScore: 0.75,
    rerankScore: 0.9,
    reranker: "aliyun/qwen3-rerank",
    rerankerAttempt: {
      reranker: "aliyun/qwen3-rerank",
      status: "succeeded",
    },
  });
});

test("retrieval runner requires a chat id", () => {
  assert.throws(
    () =>
      parseRetrievalRunConfig({
        env: {},
        args: ["--cases=evals/cases.jsonl", "--corpus=evals/data/corpus"],
      }),
    /EVAL_CHAT_ID is required/u
  );
});

test("retrieval runner rejects unsupported strategies", () => {
  assert.throws(
    () =>
      parseRetrievalRunConfig({
        env: { EVAL_CHAT_ID: "chat-id" },
        args: [
          "--cases=evals/cases.jsonl",
          "--corpus=evals/data/corpus",
          "--strategy=keyword",
        ],
      }),
    /strategy must be vector, lexical, or hybrid/u
  );
});

test("retrieval runner parses explicit options", () => {
  assert.deepEqual(
    parseRetrievalRunConfig({
      env: { EVAL_CHAT_ID: "chat-id" },
      args: [
        "--cases=evals/cases.jsonl",
        "--corpus=evals/data/corpus",
        "--strategy=lexical",
        "--rerank=false",
      ],
    }),
    {
      chatId: "chat-id",
      casesPath: "evals/cases.jsonl",
      corpusPath: "evals/data/corpus",
      strategy: "lexical",
      useRerank: false,
      k: 5,
      repeat: undefined,
      minRerankScore: null,
      evidencePageOffset: 0,
    }
  );
});

test("retrieval runner parses timing, threshold and page options", () => {
  const config = parseRetrievalRunConfig({
    env: { EVAL_CHAT_ID: "chat-id" },
    args: [
      "--cases=evals/cases.jsonl",
      "--corpus=evals/data/corpus",
      "--repeat=3",
      "--min-rerank-score=0.4",
      "--evidence-page-offset=1",
    ],
  });
  assert.equal(config.repeat, 3);
  assert.equal(config.minRerankScore, 0.4);
  assert.equal(config.evidencePageOffset, 1);
  for (const bad of ["--repeat=0", "--min-rerank-score=2"]) {
    assert.throws(() =>
      parseRetrievalRunConfig({
        env: { EVAL_CHAT_ID: "chat-id" },
        args: ["--cases=c.jsonl", "--corpus=c", bad],
      })
    );
  }
});

test("retrieval runner requires an explicit corpus path", () => {
  assert.throws(
    () =>
      parseRetrievalRunConfig({
        env: { EVAL_CHAT_ID: "chat-id" },
        args: ["--cases=evals/cases.jsonl"],
      }),
    /--corpus=<path> is required/u
  );
});
