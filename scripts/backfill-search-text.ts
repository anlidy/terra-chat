/**
 * Fill DocumentChunk.searchText for chunks indexed before jieba segmentation
 * was stored. Until then those chunks fall back to their raw content, which
 * PostgreSQL cannot match against segmented Chinese queries.
 *
 *   pnpm rag:backfill-search-text
 */
import { config as loadEnv } from "dotenv";

import { buildSearchText } from "../lib/rag/search-text";

const BATCH_SIZE = 200;

async function main(): Promise<void> {
  const queries = await import("../lib/db/queries");
  let total = 0;
  try {
    for (;;) {
      const chunks = await queries.getChunksMissingSearchText({
        limit: BATCH_SIZE,
      });
      if (chunks.length === 0) {
        break;
      }
      await queries.updateChunkSearchTexts(
        chunks.map((chunk) => ({
          id: chunk.id,
          searchText: buildSearchText(chunk.content),
        }))
      );
      total += chunks.length;
      console.log(`[backfill] Segmented ${total} chunks`);
    }
    console.log(`[backfill] Done: ${total} chunks updated`);
  } finally {
    await queries.closeDatabaseConnection();
  }
}

loadEnv({ path: ".env.local" });
loadEnv();
main().catch((error: unknown) => {
  console.error("[backfill] Failed:", error);
  process.exitCode = 1;
});
