import assert from "node:assert/strict";
import test from "node:test";

import { hybridSearch, type SearchDependencies } from "./hybrid-search";
import { createDocumentRetriever, RetrievalUnavailableError } from "./retrieve";
import type { LexicalSearchResult, RetrievalDiagnostics } from "./types";

const scope = { principalId: "owner", collectionIds: ["chat", "project"] };
const input = {
  query: "refund policy",
  scope,
  documentIds: ["allowed"],
  minRerankScore: null,
  useRerank: false,
};
const chunk = {
  chunkId: "c1",
  resourceId: "allowed",
  content: "policy",
  fileName: "policy.txt",
  pageNumber: null,
  chunkIndex: 0,
};
const lexical = { ...chunk, lexicalRank: 0.8 };
const vector = { ...chunk, vectorDistance: 0.1 };

function unexpected(): never {
  throw new Error("Unexpected dependency call");
}

function adapters(
  overrides: Partial<SearchDependencies> = {}
): SearchDependencies {
  return {
    embed: () => Promise.resolve([1, 2]),
    lexical: () => Promise.resolve([lexical]),
    vector: () => Promise.resolve([vector]),
    rerank: unexpected,
    ...overrides,
  };
}

test("full-text starts before embedding resolves and vector search need not wait for full-text", async () => {
  const pendingVector = Promise.withResolvers<number[]>();
  const pendingLexical = Promise.withResolvers<LexicalSearchResult[]>();
  const vectorStarted = Promise.withResolvers<void>();
  const calls: string[] = [];
  const diagnostics: RetrievalDiagnostics = {};
  const deps = adapters({
    embed: (query) => {
      calls.push(`embed:${query}`);
      return pendingVector.promise;
    },
    lexical: (params) => {
      assert.deepEqual(params.scope, scope);
      assert.deepEqual(params.documentIds, input.documentIds);
      assert.equal(params.limit, 20);
      calls.push(`lexical:${params.query}`);
      return pendingLexical.promise;
    },
    vector: (params) => {
      assert.deepEqual(params.scope, scope);
      assert.deepEqual(params.documentIds, input.documentIds);
      assert.deepEqual(params.embedding, [1, 2]);
      calls.push("vector");
      vectorStarted.resolve();
      return Promise.resolve([vector]);
    },
  });
  const retrieve = createDocumentRetriever({
    search: (params) => hybridSearch(params, deps),
  });
  const result = retrieve({ ...input, diagnostics, query: "  refund policy " });
  assert.deepEqual(calls, ["embed:refund policy", "lexical:refund policy"]);
  pendingVector.resolve([1, 2]);
  await vectorStarted.promise;
  assert.equal(calls.at(-1), "vector");
  pendingLexical.resolve([lexical]);

  assert.deepEqual(await result, [
    { ...vector, lexicalRank: 0.8, fusionScore: 2 / 61 },
  ]);
  assert.equal(diagnostics.vectorCount, 1);
  assert.equal(diagnostics.lexicalCount, 1);
  for (const stage of ["embedMs", "vectorMs", "lexicalMs"] as const) {
    assert.equal(typeof diagnostics[stage], "number");
  }
});

test("an absent or empty scope and an empty document allowlist never reach adapters", async () => {
  const deps = adapters({
    embed: unexpected,
    vector: unexpected,
    lexical: unexpected,
  });
  for (const filter of [
    { scope: undefined },
    { scope: { ...scope, principalId: "" } },
    { scope: { ...scope, collectionIds: [] } },
    { documentIds: [] },
  ]) {
    assert.deepEqual(await hybridSearch({ ...input, ...filter }, deps), []);
  }
});

test("lexical-only skips embedding, vector-only accepts a precomputed embedding", async () => {
  const first: RetrievalDiagnostics = {};
  const second: RetrievalDiagnostics = {};
  await hybridSearch(
    { ...input, diagnostics: first, strategy: "lexical" },
    adapters({ embed: unexpected, vector: unexpected })
  );
  assert.equal(first.lexicalCount, 1);
  assert.equal(first.vectorCount, undefined);
  await hybridSearch(
    { ...input, diagnostics: second, strategy: "vector", embedding: [9] },
    adapters({
      embed: unexpected,
      lexical: unexpected,
      vector: ({ embedding }) => {
        assert.deepEqual(embedding, [9]);
        return Promise.resolve([vector]);
      },
    })
  );
  assert.equal(second.vectorCount, 1);
  assert.equal(second.lexicalCount, undefined);
  assert.equal(second.embedMs, undefined);
});

test("zero matches from both branches are a successful empty result", async () => {
  const diagnostics: RetrievalDiagnostics = {};
  const empty = () => Promise.resolve([]);
  const chunks = await hybridSearch(
    { ...input, diagnostics, useRerank: true },
    adapters({ vector: empty, lexical: empty })
  );
  assert.deepEqual(chunks, []);
  assert.equal(diagnostics.lexicalCount, 0);
  assert.equal(diagnostics.vectorCount, 0);
  assert.equal(diagnostics.lexicalError, undefined);
  assert.equal(diagnostics.vectorError, undefined);
  assert.equal(diagnostics.rerankMs, undefined);
});

test("a timed-out embedding still returns lexical candidates", async () => {
  const diagnostics: RetrievalDiagnostics = {};
  const results = await hybridSearch(
    { ...input, diagnostics },
    adapters({
      embed: () =>
        Promise.reject(new DOMException("sensitive query", "TimeoutError")),
      vector: unexpected,
    })
  );
  assert.deepEqual(results, [{ ...lexical, fusionScore: 1 / 61 }]);
  assert.equal(diagnostics.vectorError, "embedding_timeout");
  assert.equal(diagnostics.vectorCount, undefined);
  assert.equal(diagnostics.vectorMs, undefined);
  assert.equal(typeof diagnostics.embedMs, "number");
  assert.equal(diagnostics.lexicalCount, 1);
});

test("vector SQL failure preserves lexical search, reranking and the relevance threshold", async () => {
  const diagnostics: RetrievalDiagnostics = {};
  const results = await hybridSearch(
    { ...input, diagnostics, useRerank: true, minRerankScore: 0.5, limit: 2 },
    adapters({
      lexical: () => Promise.resolve([lexical, { ...lexical, chunkId: "c2" }]),
      vector: () => Promise.reject(new Error("secret SQL parameter")),
      rerank: ({ documents, topK, requireScores }) => {
        assert.equal(topK, 2);
        assert.equal(requireScores, true);
        return Promise.resolve(
          documents.map((doc, i) => ({
            ...doc,
            reranker: "aliyun/qwen3-rerank" as const,
            rerankScore: i ? 0.1 : 0.5,
          }))
        );
      },
    })
  );
  assert.deepEqual(
    results.map((row) => row.chunkId),
    ["c1"]
  );
  assert.equal(diagnostics.vectorError, "vector_failed");
  assert.equal(diagnostics.thresholdDropped, 1);
  assert.equal(typeof diagnostics.vectorMs, "number");
  assert.equal(typeof diagnostics.rerankMs, "number");
  assert.doesNotMatch(JSON.stringify(diagnostics), /secret/u);
});

test("lexical failure preserves vector matches and never counts as an empty lexical result", async () => {
  const diagnostics: RetrievalDiagnostics = {};
  const results = await hybridSearch(
    { ...input, diagnostics },
    adapters({
      lexical: () => {
        throw new Error("SQL statement", {
          cause: new DOMException("timeout", "TimeoutError"),
        });
      },
    })
  );
  assert.deepEqual(results, [{ ...vector, fusionScore: 1 / 61 }]);
  assert.equal(diagnostics.lexicalError, "lexical_timeout");
  assert.equal(diagnostics.lexicalCount, undefined);
});

test("a healthy empty branch and a failed branch remain distinguishable", async () => {
  const diagnostics: RetrievalDiagnostics = {};
  const results = await hybridSearch(
    { ...input, diagnostics },
    adapters({
      lexical: () => Promise.resolve([]),
      vector: unexpected,
    })
  );
  assert.deepEqual(results, []);
  assert.equal(diagnostics.vectorError, "vector_failed");
  assert.equal(diagnostics.lexicalCount, 0);
});

for (const strategy of ["vector", "lexical", "hybrid"] as const) {
  test(`${strategy} fails explicitly when all requested branches fail`, async () => {
    const diagnostics: RetrievalDiagnostics = {};
    const fail = () => Promise.reject(new Error("secret document"));
    await assert.rejects(
      hybridSearch(
        { ...input, diagnostics, strategy },
        adapters({ vector: fail, lexical: fail })
      ),
      (error) => {
        assert.ok(error instanceof RetrievalUnavailableError);
        assert.equal(error.strategy, strategy);
        assert.doesNotMatch(error.message, /secret/u);
        return true;
      }
    );
    assert.equal(Boolean(diagnostics.vectorError), strategy !== "lexical");
    assert.equal(Boolean(diagnostics.lexicalError), strategy !== "vector");
  });
}

test("caller cancellation reaches both branches, waits for cleanup and never reranks", async () => {
  const controller = new AbortController();
  const { signal } = controller;
  const stopped = Promise.withResolvers<LexicalSearchResult[]>();
  const events: string[] = [];
  const result = hybridSearch(
    { ...input, signal, useRerank: true },
    adapters({
      embed: (_query, passedSignal) => {
        assert.equal(passedSignal, signal);
        return new Promise((_resolve, reject) =>
          signal.addEventListener("abort", () => {
            events.push("embed aborted");
            reject(signal.reason);
          })
        );
      },
      lexical: (params) => {
        assert.equal(params.signal, signal);
        return stopped.promise.finally(() => events.push("lexical stopped"));
      },
      vector: unexpected,
    })
  ).finally(() => events.push("retrieval stopped"));
  controller.abort();
  stopped.resolve([lexical]);
  await assert.rejects(result, { name: "AbortError" });
  assert.deepEqual(events, [
    "embed aborted",
    "lexical stopped",
    "retrieval stopped",
  ]);
});

test("remote rerank failure remains visible even when heuristic scores are returned", async () => {
  const diagnostics: RetrievalDiagnostics = {};
  const results = await hybridSearch(
    { ...input, diagnostics, useRerank: true, minRerankScore: 0.7 },
    adapters({
      rerank: () =>
        Promise.resolve([
          {
            ...chunk,
            reranker: "heuristic",
            rerankScore: 0.1,
            rerankerAttempt: {
              reranker: "aliyun/qwen3-rerank",
              status: "failed",
            },
          },
        ]),
    })
  );
  assert.equal(results.length, 1);
  assert.equal(diagnostics.rerankError, "rerank_failed");
});
