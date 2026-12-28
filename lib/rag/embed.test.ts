import assert from "node:assert/strict";
import test, { afterEach, beforeEach, mock } from "node:test";

import { embedText, embedTexts } from "./embed";

const savedKey = process.env.ZHIPU_API_KEY;
beforeEach(() => {
  process.env.ZHIPU_API_KEY = "unit-test-only";
});
afterEach(() => {
  mock.restoreAll();
  if (savedKey === undefined) {
    Reflect.deleteProperty(process.env, "ZHIPU_API_KEY");
  } else {
    process.env.ZHIPU_API_KEY = savedKey;
  }
});

test("missing embedding credentials fail before sending the query", async () => {
  process.env.ZHIPU_API_KEY = " ";
  const request = mock.method(globalThis, "fetch", () => {
    throw new Error("Unexpected request");
  });
  await assert.rejects(embedText("private query"), /ZHIPU_API_KEY/u);
  assert.equal(request.mock.callCount(), 0);
});

function embeddingResponse(inputs: string[]): Response {
  return Response.json({
    data: inputs.map((input, index) => ({
      embedding: [input.length, index],
      index,
      object: "embedding",
    })),
    model: "embedding-3",
    object: "list",
  });
}

test("embedTexts batches large inputs and preserves their order", async () => {
  const previousFetch = globalThis.fetch;
  const batchSizes: number[] = [];

  globalThis.fetch = (_input, init) => {
    const body = JSON.parse(String(init?.body)) as { input: string[] };
    batchSizes.push(body.input.length);
    return Promise.resolve(embeddingResponse(body.input));
  };

  try {
    const inputs = Array.from({ length: 65 }, (_, index) => `chunk-${index}`);
    const embeddings = await embedTexts(inputs, { context: "test.pdf" });

    assert.deepEqual(batchSizes, [64, 1]);
    assert.equal(embeddings.length, inputs.length);
    assert.deepEqual(embeddings[0], [7, 0]);
    assert.deepEqual(embeddings[64], [8, 0]);
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test("embedTexts retries a transient network failure", async () => {
  const previousFetch = globalThis.fetch;
  let attempts = 0;

  globalThis.fetch = (_input, init) => {
    attempts += 1;
    if (attempts === 1) {
      return Promise.reject(
        new TypeError("fetch failed", {
          cause: Object.assign(new Error("connect timed out"), {
            code: "UND_ERR_CONNECT_TIMEOUT",
          }),
        })
      );
    }
    const body = JSON.parse(String(init?.body)) as { input: string[] };
    return Promise.resolve(embeddingResponse(body.input));
  };

  try {
    assert.deepEqual(await embedTexts(["hello"], { context: "test.pdf" }), [
      [5, 0],
    ]);
    assert.equal(attempts, 2);
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test("embedTexts reports non-retryable API errors with response details", async () => {
  const previousFetch = globalThis.fetch;
  let attempts = 0;

  globalThis.fetch = () => {
    attempts += 1;
    return Promise.resolve(
      Response.json(
        { error: { code: "1001", message: "invalid api key" } },
        { status: 401 }
      )
    );
  };

  try {
    await assert.rejects(
      () => embedTexts(["hello"], { context: "test.pdf" }),
      /Zhipu embedding failed \(status=401.*invalid api key/u
    );
    assert.equal(attempts, 1);
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test("embedTexts rejects responses that omit an input index", async () => {
  const previousFetch = globalThis.fetch;

  globalThis.fetch = () =>
    Promise.resolve(
      Response.json({
        data: [
          { embedding: [1], index: 0 },
          { embedding: [2], index: 0 },
        ],
      })
    );

  try {
    await assert.rejects(
      () => embedTexts(["first", "second"]),
      /response omitted one or more inputs/u
    );
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test("query embedding deadline cancels the underlying request without retry", async () => {
  const timeout = new AbortController();
  const deadlines: number[] = [];
  mock.method(AbortSignal, "timeout", (ms: number) => {
    deadlines.push(ms);
    return ms === 8000 ? timeout.signal : new AbortController().signal;
  });
  let attempts = 0;
  mock.method(globalThis, "fetch", (_url: unknown, init: RequestInit) => {
    attempts += 1;
    const signal = init.signal;
    assert.ok(signal);
    return new Promise((_resolve, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason), {
        once: true,
      });
    });
  });
  const result = embedText("query", new AbortController().signal);
  timeout.abort(new DOMException("deadline", "TimeoutError"));
  await assert.rejects(result, { name: "TimeoutError" });
  assert.deepEqual(deadlines, [8000, 60_000]);
  assert.equal(attempts, 1);
});

test("cancelling a query during embedding backoff prevents the next attempt", async () => {
  const request = new AbortController();
  const retrying = Promise.withResolvers<void>();
  mock.method(console, "warn", () => retrying.resolve());
  let attempts = 0;
  mock.method(globalThis, "fetch", () => {
    attempts += 1;
    return Promise.resolve(new Response("retry later", { status: 429 }));
  });
  const result = embedText("query", request.signal);
  await retrying.promise;
  request.abort();
  await assert.rejects(result, { name: "AbortError" });
  assert.equal(attempts, 1);
});
