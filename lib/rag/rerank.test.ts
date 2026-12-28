import assert from "node:assert/strict";
import test, { mock } from "node:test";

import { calculateRelevanceScore, rerankDocuments } from "./rerank";

const documents = [
  {
    content: "alpha policy",
    chunkIndex: 0,
    fileName: "policy.md",
    pageNumber: null,
  },
  {
    content: "unrelated text",
    chunkIndex: 1,
    fileName: "policy.md",
    pageNumber: null,
  },
];

test("rerankDocuments records when reranking is not needed", async () => {
  const results = await rerankDocuments({
    query: "alpha",
    documents,
    topK: 2,
  });

  assert.deepEqual(
    results.map((result) => result.reranker),
    ["identity", "identity"]
  );
});

test("rerankDocuments records the heuristic fallback", async () => {
  const previousKey = process.env.ALIYUN_RERANK_API_KEY;
  const previousBaseUrl = process.env.ALIYUN_RERANK_BASE_URL;
  process.env.ALIYUN_RERANK_API_KEY = "";
  process.env.ALIYUN_RERANK_BASE_URL = "";

  try {
    const results = await rerankDocuments({
      query: "alpha",
      documents,
      topK: 1,
    });

    assert.equal(results[0]?.reranker, "heuristic");
  } finally {
    process.env.ALIYUN_RERANK_API_KEY = previousKey ?? "";
    process.env.ALIYUN_RERANK_BASE_URL = previousBaseUrl ?? "";
  }
});

test("rerankDocuments records the remote reranker", async () => {
  const previousFetch = globalThis.fetch;
  const previousKey = process.env.ALIYUN_RERANK_API_KEY;
  const previousBaseUrl = process.env.ALIYUN_RERANK_BASE_URL;
  process.env.ALIYUN_RERANK_API_KEY = "test-key";
  process.env.ALIYUN_RERANK_BASE_URL =
    "https://workspace.cn-beijing.maas.aliyuncs.com/api/v1/";
  let requestUrl = "";
  let requestInit: RequestInit | undefined;
  globalThis.fetch = (input, init) => {
    requestUrl = String(input);
    requestInit = init;
    return Promise.resolve(
      new Response(
        JSON.stringify({
          output: { results: [{ index: 1, relevance_score: 0.9 }] },
        }),
        { status: 200 }
      )
    );
  };

  try {
    const results = await rerankDocuments({
      query: "alpha",
      documents,
      topK: 1,
    });

    assert.equal(results[0]?.reranker, "aliyun/qwen3-rerank");
    assert.deepEqual(results[0]?.rerankerAttempt, {
      reranker: "aliyun/qwen3-rerank",
      status: "succeeded",
    });
    assert.equal(
      requestUrl,
      "https://workspace.cn-beijing.maas.aliyuncs.com/api/v1/services/rerank/text-rerank/text-rerank"
    );
    assert.deepEqual(JSON.parse(String(requestInit?.body)), {
      model: "qwen3-rerank",
      input: {
        query: "alpha",
        documents: ["alpha policy", "unrelated text"],
      },
      parameters: {
        top_n: 1,
        return_documents: false,
      },
    });
  } finally {
    globalThis.fetch = previousFetch;
    process.env.ALIYUN_RERANK_API_KEY = previousKey ?? "";
    process.env.ALIYUN_RERANK_BASE_URL = previousBaseUrl ?? "";
  }
});

test("rerankDocuments records a failed remote attempt before fallback", async () => {
  const previousFetch = globalThis.fetch;
  const previousKey = process.env.ALIYUN_RERANK_API_KEY;
  const previousBaseUrl = process.env.ALIYUN_RERANK_BASE_URL;
  process.env.ALIYUN_RERANK_API_KEY = "test-key";
  process.env.ALIYUN_RERANK_BASE_URL =
    "https://workspace.cn-beijing.maas.aliyuncs.com/api/v1";
  globalThis.fetch = () =>
    Promise.resolve(new Response('{"code":"InvalidApiKey"}', { status: 401 }));

  try {
    const results = await rerankDocuments({
      query: "alpha",
      documents,
      topK: 1,
    });

    assert.equal(results[0]?.reranker, "heuristic");
    assert.equal(results[0]?.rerankerAttempt?.status, "failed");
    assert.match(results[0]?.rerankerAttempt?.error ?? "", /401/u);
    assert.doesNotMatch(
      results[0]?.rerankerAttempt?.error ?? "",
      /InvalidApiKey/u
    );
  } finally {
    globalThis.fetch = previousFetch;
    process.env.ALIYUN_RERANK_API_KEY = previousKey ?? "";
    process.env.ALIYUN_RERANK_BASE_URL = previousBaseUrl ?? "";
  }
});

test("heuristic scoring segments Chinese instead of splitting on spaces", () => {
  const query = "北辰试点的工作日故障响应时间目标是多少？";
  const relevant = calculateRelevanceScore(
    query,
    "北辰试点的服务目标为工作日故障响应时间不超过 30 分钟。"
  );
  const unrelated = calculateRelevanceScore(
    query,
    "Atlas 的公开试点将于十月开始，覆盖三个城市。"
  );

  assert.ok(relevant > unrelated, `${relevant} <= ${unrelated}`);
});

test("rerankDocuments scores a short list remotely when scores are required", async () => {
  const previousFetch = globalThis.fetch;
  const previousKey = process.env.ALIYUN_RERANK_API_KEY;
  const previousBaseUrl = process.env.ALIYUN_RERANK_BASE_URL;
  process.env.ALIYUN_RERANK_API_KEY = "test-key";
  process.env.ALIYUN_RERANK_BASE_URL = "https://rerank.example/api/v1";
  let called = false;
  globalThis.fetch = () => {
    called = true;
    return Promise.resolve(
      new Response(
        JSON.stringify({
          output: {
            results: [
              { index: 0, relevance_score: 0.8 },
              { index: 1, relevance_score: 0.1 },
            ],
          },
        }),
        { status: 200 }
      )
    );
  };

  try {
    const results = await rerankDocuments({
      query: "alpha",
      documents,
      topK: 5,
      requireScores: true,
    });

    assert.equal(called, true);
    assert.deepEqual(
      results.map((result) => result.rerankScore),
      [0.8, 0.1]
    );
  } finally {
    globalThis.fetch = previousFetch;
    process.env.ALIYUN_RERANK_API_KEY = previousKey ?? "";
    process.env.ALIYUN_RERANK_BASE_URL = previousBaseUrl ?? "";
  }
});

test("remote timeout uses heuristics, while a caller abort never does", async () => {
  const previousKey = process.env.ALIYUN_RERANK_API_KEY;
  const previousBaseUrl = process.env.ALIYUN_RERANK_BASE_URL;
  process.env.ALIYUN_RERANK_API_KEY = "test-key";
  process.env.ALIYUN_RERANK_BASE_URL = "https://rerank.test.invalid";
  try {
    const timeout = new AbortController();
    mock.method(AbortSignal, "timeout", (ms: number) => {
      assert.equal(ms, 6000);
      return timeout.signal;
    });
    mock.method(globalThis, "fetch", (_url: unknown, init: RequestInit) => {
      const signal = init.signal;
      assert.ok(signal);
      return new Promise((_resolve, reject) => {
        signal.addEventListener("abort", () => reject(signal.reason), {
          once: true,
        });
      });
    });
    const cancelled = new AbortController();
    const args = { query: "alpha", documents, topK: 1 };
    const stopped = rerankDocuments({ ...args, signal: cancelled.signal });
    cancelled.abort();
    await assert.rejects(stopped, { name: "AbortError" });

    const slow = rerankDocuments(args);
    timeout.abort(new DOMException("late", "TimeoutError"));
    const result = await slow;
    assert.equal(result[0]?.rerankerAttempt?.error, "rerank_timeout");
    assert.equal(result[0]?.reranker, "heuristic");
  } finally {
    mock.restoreAll();
    process.env.ALIYUN_RERANK_API_KEY = previousKey ?? "";
    process.env.ALIYUN_RERANK_BASE_URL = previousBaseUrl ?? "";
  }
});
