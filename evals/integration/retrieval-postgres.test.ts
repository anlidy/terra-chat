import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { after, before, describe } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import postgres from "postgres";

import { RAG_EMBEDDING_DIMENSIONS } from "../../lib/rag/config";
import { hybridSearch } from "../../lib/rag/hybrid-search";
import {
  type RetrievalDiagnostics,
  RetrievalUnavailableError,
} from "../../lib/rag/types";

// Never infer a test database from the application's environment. Pass parsed
// fields to the driver, so connection options cannot redirect the socket.
function localOptions() {
  const raw = process.env.RAG_TEST_POSTGRES_URL;
  const database = process.env.RAG_TEST_DB;
  const url = raw && URL.canParse(raw) ? new URL(raw) : undefined;
  if (
    !url ||
    !["postgres:", "postgresql:"].includes(url.protocol) ||
    url.hostname !== "127.0.0.1" ||
    url.search ||
    url.hash ||
    !database ||
    !/^[a-zA-Z0-9_-]{1,63}$/u.test(database) ||
    ["postgres", "template0", "template1"].includes(database.toLowerCase()) ||
    /(?:^|[_-])(prod|production|live)(?:$|[_-])/iu.test(database) ||
    url.pathname !== `/${database}`
  ) {
    throw new Error("Expected a 127.0.0.1 test database matching RAG_TEST_DB");
  }
  return {
    host: "127.0.0.1",
    port: Number(url.port || 5432),
    database,
    username: decodeURIComponent(url.username) || undefined,
    password: () => decodeURIComponent(url.password),
    max: 1,
    ssl: false,
    prepare: false,
    connect_timeout: 4,
    connection: { statement_timeout: 13_000 },
  };
}

const vector = [1, ...new Array<number>(RAG_EMBEDDING_DIMENSIONS - 1).fill(0)];
const owner = randomUUID();
const chat = randomUUID();
const project = randomUUID();

async function fixture(db: postgres.Sql) {
  await db`create temporary table "DocumentResource" (
    id uuid, "userId" uuid, status text, "fileName" text)`;
  await db`create temporary table "CollectionResource" (
    "resourceId" uuid, "collectionId" uuid, "isEnabled" boolean)`;
  await db`create temporary table "FixtureChunk" (
    id uuid, "resourceId" uuid, content text, "chunkIndex" integer,
    "pageNumber" integer, embedding vector)`;
  async function add({
    principal = owner,
    collections = [chat],
    enabled = true,
    status = "ready",
    plain = false,
  } = {}) {
    const id = randomUUID();
    await db`insert into pg_temp."DocumentResource" values
      (${id}, ${principal}, ${status}, 'guide.txt')`;
    for (const collection of collections) {
      await db`insert into pg_temp."CollectionResource" values
        (${id}, ${collection}, ${enabled})`;
    }
    await db`insert into pg_temp."FixtureChunk" values
      (${randomUUID()}, ${id}, 'policy', 0, 1, ${plain ? null : JSON.stringify(vector)}::vector)`;
    return id;
  }
  const shared = await add({ collections: [chat, project] });
  const second = await add();
  const text = await add({ plain: true, collections: [project] });
  await add({ enabled: false });
  await add({ status: "queued" });
  await add({ collections: [randomUUID()] });
  await add({ principal: randomUUID() });
  return { shared, second, text };
}

async function setView(db: postgres.Sql, mode: "normal" | "broken" | "slow") {
  // The vector query never reads searchText. Break only the lexical query.
  const searchText =
    mode === "broken"
      ? db`(1 / ("chunkIndex" - "chunkIndex"))::text`
      : db`content`;
  await db`create or replace temporary view "DocumentChunk" as
    select c.*, ${searchText} as "searchText" from pg_temp."FixtureChunk" c
    ${mode === "slow" ? db`cross join pg_sleep(18)` : db``}`;
}

const input = {
  scope: { principalId: owner, collectionIds: [chat, project] },
  query: "policy",
  embedding: vector,
  useRerank: false,
};

const skip =
  !process.env.RAG_TEST_POSTGRES_URL && "Set an explicit local test database";
describe("PostgreSQL retrieval", { skip }, () => {
  let db: postgres.Sql;
  let observer: postgres.Sql;
  let docs: Awaited<ReturnType<typeof fixture>>;
  before(async () => {
    const options = localOptions();
    db = postgres(options);
    observer = postgres(options);
    const [check] = await db`select inet_server_addr() = '127.0.0.1'::inet
        and current_database() = ${options.database} as local`;
    if (!check.local || Object.hasOwn(globalThis, "_postgresClient")) {
      throw new Error("Expected an isolated loopback PostgreSQL test server");
    }
    // The application reuses this process-local client. A single backend
    // keeps all fixture data in pg_temp and drops it on disconnect.
    Object.assign(globalThis, { _postgresClient: db });
    process.env.POSTGRES_URL = `postgres://127.0.0.1:${options.port}/${options.database}`;
    docs = await fixture(db);
  });

  after(async () => {
    await Promise.all([db?.end({ timeout: 2 }), observer?.end({ timeout: 2 })]);
  });

  test("each ready, authorized chunk counts once and plain text stays lexical", async () => {
    const { shared, second, text } = docs;
    await setView(db, "normal");
    const diagnostics: RetrievalDiagnostics = {};
    const chunks = await hybridSearch({ ...input, diagnostics });
    assert.equal(diagnostics.vectorCount, 2);
    assert.equal(diagnostics.lexicalCount, 3);
    assert.equal(chunks.length, 3);
    assert.deepEqual(
      new Set(chunks.map((c) => c.resourceId)),
      new Set([shared, second, text])
    );
    assert.equal(chunks.at(-1)?.resourceId, text);
    assert.equal(chunks.at(-1)?.vectorDistance, undefined);
    assert.deepEqual(await hybridSearch({ ...input, documentIds: [] }), []);
    assert.deepEqual(
      await hybridSearch({
        ...input,
        strategy: "vector",
        documentIds: [text],
      }),
      []
    );
  });

  test("one failed branch falls back, no working branches raise an error", async () => {
    const { shared } = docs;
    await setView(db, "normal");
    const badVector = { ...input, embedding: [1] };
    const brokenVector: RetrievalDiagnostics = {};
    const lexicalOnly = await hybridSearch({
      ...badVector,
      documentIds: [shared],
      diagnostics: brokenVector,
    });
    assert.equal(brokenVector.vectorError, "vector_failed");
    assert.equal(lexicalOnly.length, 1);
    assert.equal(lexicalOnly[0]?.resourceId, shared);
    await assert.rejects(
      hybridSearch({ ...badVector, strategy: "vector" }),
      RetrievalUnavailableError
    );

    await setView(db, "broken");
    const fallback: RetrievalDiagnostics = {};
    const vectorOnly = await hybridSearch({
      ...input,
      diagnostics: fallback,
    });
    assert.equal(vectorOnly.length, 2);
    assert.equal(fallback.lexicalError, "lexical_failed");
    await assert.rejects(hybridSearch(badVector), RetrievalUnavailableError);
    await assert.rejects(
      hybridSearch({ ...input, strategy: "lexical" }),
      RetrievalUnavailableError
    );
  });

  test("caller abort and deadline cancel active statements and leave the connection usable", async () => {
    const slow = { ...input, strategy: "lexical" as const };
    await setView(db, "slow");
    const [{ pid }] = await db`select pg_backend_pid() as pid`;
    const sleeping = async () => {
      const [row] =
        await observer`select wait_event from pg_stat_activity where pid = ${pid}`;
      return row?.wait_event === "PgSleep";
    };
    const controller = new AbortController();
    const request = hybridSearch({
      ...slow,
      signal: controller.signal,
    }).catch((error: unknown) => error);
    const started = performance.now();
    try {
      const until = Date.now() + 4000;
      while (!(await sleeping())) {
        assert.ok(
          Date.now() < until,
          "PostgreSQL did not start the slow query"
        );
        await delay(20);
      }
    } finally {
      controller.abort();
    }
    const cancellation = await request;
    // A server timeout at 13s would also stop pg_sleep, but too late.
    assert.ok(performance.now() - started < 8000, "Caller abort was ignored");
    assert.ok(
      cancellation instanceof Error && cancellation.name === "AbortError"
    );
    assert.equal(await sleeping(), false);

    const diagnostics: RetrievalDiagnostics = {};
    const deadlineStart = performance.now();
    await assert.rejects(
      hybridSearch({ ...slow, diagnostics }),
      RetrievalUnavailableError
    );
    assert.equal(diagnostics.lexicalError, "lexical_timeout");
    assert.ok(
      performance.now() - deadlineStart < 12_000,
      "SQL deadline was ignored"
    );
    assert.equal(await sleeping(), false);
    const [connection] = await db`select pg_backend_pid() as pid`;
    assert.equal(connection.pid, pid);

    await setView(db, "normal");
    assert.equal((await hybridSearch(input)).length, 3);
  });
});
