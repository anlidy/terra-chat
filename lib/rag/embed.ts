import { setTimeout as delay } from "node:timers/promises";
import { RAG_EMBEDDING_DIMENSIONS, RAG_EMBEDDING_MODEL } from "./config";

const EMBEDDING_ENDPOINT = "https://open.bigmodel.cn/api/paas/v4/embeddings";
const EMBEDDING_BATCH_SIZE = 64;
const EMBEDDING_MAX_ATTEMPTS = 3;
const EMBEDDING_REQUEST_TIMEOUT_MS = 60_000;
// Interactive queries share one deadline across HTTP attempts and backoff.
// Bulk ingestion retains its separate per-request budget.
const QUERY_EMBEDDING_TIMEOUT_MS = 8000;

export class EmbeddingConfigurationError extends Error {}

type EmbeddingResponse = {
  data?: Array<{
    embedding?: unknown;
    index?: unknown;
  }>;
};

function responseDetails(body: string): string {
  const compact = body.replaceAll(/\s+/gu, " ").trim();
  return compact.length > 500 ? `${compact.slice(0, 500)}…` : compact;
}

function errorDetails(error: unknown): string {
  if (!(error instanceof Error)) {
    return String(error);
  }

  const cause = error.cause;
  if (cause && typeof cause === "object" && "code" in cause) {
    return `${error.message}; cause=${String(cause.code)}`;
  }
  return error.message;
}

function isRetryableStatus(status: number): boolean {
  return status === 408 || status === 429 || status >= 500;
}

async function requestEmbeddingBatch({
  inputs,
  batchNumber,
  batchCount,
  context,
  signal,
}: {
  inputs: string[];
  batchNumber: number;
  batchCount: number;
  context?: string;
  signal?: AbortSignal;
}): Promise<number[][]> {
  let lastError: unknown;

  for (let attempt = 1; attempt <= EMBEDDING_MAX_ATTEMPTS; attempt += 1) {
    signal?.throwIfAborted();
    let response: Response;
    let body: string;
    try {
      const requestTimeout = AbortSignal.timeout(EMBEDDING_REQUEST_TIMEOUT_MS);
      const deadline = signal
        ? AbortSignal.any([signal, requestTimeout])
        : requestTimeout;
      response = await fetch(EMBEDDING_ENDPOINT, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${process.env.ZHIPU_API_KEY}`,
        },
        body: JSON.stringify({
          model: RAG_EMBEDDING_MODEL,
          input: inputs,
          dimensions: RAG_EMBEDDING_DIMENSIONS,
        }),
        signal: deadline,
      });
      body = await response.text();
      deadline.throwIfAborted();
    } catch (error) {
      signal?.throwIfAborted();
      lastError = error;
      if (attempt < EMBEDDING_MAX_ATTEMPTS) {
        const retryDelayMs = attempt * 250;
        console.warn(
          `[rag:embed] Retrying batch ${batchNumber}/${batchCount} attempt ${attempt + 1}/${EMBEDDING_MAX_ATTEMPTS} in ${retryDelayMs}ms${context ? ` (${context})` : ""}`
        );
        await delay(retryDelayMs, undefined, { signal });
        continue;
      }
      break;
    }

    if (!response.ok) {
      const details = responseDetails(body);
      const error = new Error(
        `Zhipu embedding failed (status=${response.status}${details ? `, response=${details}` : ""})`
      );
      if (!isRetryableStatus(response.status)) {
        throw error;
      }
      lastError = error;
      if (attempt < EMBEDDING_MAX_ATTEMPTS) {
        const retryDelayMs = attempt * 250;
        console.warn(
          `[rag:embed] Retrying batch ${batchNumber}/${batchCount} attempt ${attempt + 1}/${EMBEDDING_MAX_ATTEMPTS} in ${retryDelayMs}ms${context ? ` (${context})` : ""}`
        );
        await delay(retryDelayMs, undefined, { signal });
        continue;
      }
      break;
    }

    let payload: EmbeddingResponse;
    try {
      payload = JSON.parse(body) as EmbeddingResponse;
    } catch (error) {
      throw new Error("Zhipu embedding returned invalid JSON", {
        cause: error,
      });
    }

    if (!Array.isArray(payload.data) || payload.data.length !== inputs.length) {
      throw new Error(
        `Zhipu embedding returned ${payload.data?.length ?? 0} vectors for ${inputs.length} inputs`
      );
    }

    const embeddings = new Array<number[] | undefined>(inputs.length).fill(
      undefined
    );
    for (const item of payload.data) {
      if (
        typeof item.index !== "number" ||
        item.index < 0 ||
        item.index >= inputs.length ||
        !Array.isArray(item.embedding) ||
        item.embedding.length === 0 ||
        !item.embedding.every(Number.isFinite)
      ) {
        throw new Error("Zhipu embedding returned an invalid vector payload");
      }
      embeddings[item.index] = item.embedding;
    }

    return embeddings.map((embedding) => {
      if (embedding === undefined) {
        throw new Error("Zhipu embedding response omitted one or more inputs");
      }
      return embedding;
    });
  }

  throw new Error(
    `Zhipu embedding request failed after ${EMBEDDING_MAX_ATTEMPTS} attempts for batch ${batchNumber}/${batchCount}${context ? ` (${context})` : ""}: ${errorDetails(lastError)}`,
    { cause: lastError }
  );
}

export async function embedTexts(
  texts: string[],
  { context, signal }: { context?: string; signal?: AbortSignal } = {}
): Promise<number[][]> {
  if (texts.length === 0) {
    return [];
  }

  signal?.throwIfAborted();
  if (!process.env.ZHIPU_API_KEY?.trim()) {
    throw new EmbeddingConfigurationError(
      "ZHIPU_API_KEY is required for embeddings"
    );
  }
  const batchCount = Math.ceil(texts.length / EMBEDDING_BATCH_SIZE);
  const embeddings: number[][] = [];

  for (let offset = 0; offset < texts.length; offset += EMBEDDING_BATCH_SIZE) {
    const batchNumber = offset / EMBEDDING_BATCH_SIZE + 1;
    const batch = texts.slice(offset, offset + EMBEDDING_BATCH_SIZE);
    const startedAt = Date.now();
    if (context) {
      console.log(
        `[rag:embed] Embedding batch ${batchNumber}/${batchCount} (${batch.length} chunks, ${context})`
      );
    }
    embeddings.push(
      ...(await requestEmbeddingBatch({
        inputs: batch,
        batchNumber,
        batchCount,
        context,
        signal,
      }))
    );
    if (context) {
      console.log(
        `[rag:embed] Embedded batch ${batchNumber}/${batchCount} in ${Date.now() - startedAt}ms (${context})`
      );
    }
  }

  return embeddings;
}

export async function embedText(
  text: string,
  signal?: AbortSignal
): Promise<number[]> {
  const timeout = AbortSignal.timeout(QUERY_EMBEDDING_TIMEOUT_MS);
  const deadline = signal ? AbortSignal.any([signal, timeout]) : timeout;
  try {
    const [embedding] = await embedTexts([text], { signal: deadline });
    if (embedding === undefined) {
      throw new Error("Zhipu embedding returned no vector");
    }
    return embedding;
  } catch (error) {
    // Node's abortable delay rejects with AbortError regardless of the reason.
    deadline.throwIfAborted();
    throw error;
  }
}
