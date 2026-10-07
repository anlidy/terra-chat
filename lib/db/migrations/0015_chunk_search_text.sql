DROP INDEX IF EXISTS "content_search_idx";--> statement-breakpoint
ALTER TABLE "DocumentChunk" ADD COLUMN "searchText" text;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "chunk_search_text_idx" ON "DocumentChunk" USING gin (to_tsvector('simple', coalesce("searchText", "content")));