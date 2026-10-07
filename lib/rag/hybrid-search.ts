import { lexicalSearch, similaritySearch } from "@/lib/db/queries";
import { resolveMinRerankScore } from "./config";
import { reciprocalRankFusion } from "./fusion";
import { applyRelevanceThreshold } from "./relevance";
import { rerankDocuments } from "./rerank";
import type {
  LexicalSearchResult,
  RankedSearchResult,
  RetrievalDiagnostics,
  RetrievalStrategy,
  RetrievedChunk,
  VectorSearchResult,
} from "./types";

type HybridSearchInput = {
  scope?: {
    principalId: string;
    collectionIds: string[];
  };
  query: string;
  embedding?: number[];
  documentIds?: string[];
  limit?: number;
  vectorLimit?: number;
  lexicalLimit?: number;
  useRerank?: boolean;
  strategy?: RetrievalStrategy;
  /** Overrides RAG_MIN_RERANK_SCORE; null disables the threshold. */
  minRerankScore?: number | null;
  diagnostics?: RetrievalDiagnostics;
};

async function timed<T>(
  run: () => Promise<T>,
  record: (milliseconds: number) => void
): Promise<T> {
  const startedAt = performance.now();
  try {
    return await run();
  } finally {
    record(performance.now() - startedAt);
  }
}

function rankVectorResults(
  results: VectorSearchResult[]
): RankedSearchResult[] {
  return results.map((result, index) => ({
    ...result,
    source: "vector",
    rank: index + 1,
  }));
}

function rankLexicalResults(
  results: LexicalSearchResult[]
): RankedSearchResult[] {
  return results.map((result, index) => ({
    ...result,
    source: "lexical",
    rank: index + 1,
  }));
}

export async function hybridSearch({
  scope,
  query,
  embedding,
  documentIds,
  limit = 5,
  vectorLimit = 20,
  lexicalLimit = 20,
  useRerank = true,
  strategy = "hybrid",
  minRerankScore = resolveMinRerankScore(),
  diagnostics = {},
}: HybridSearchInput): Promise<RetrievedChunk[]> {
  if (!scope || scope.collectionIds.length === 0) {
    return [];
  }
  const searchVector = (): Promise<VectorSearchResult[]> => {
    if (embedding === undefined) {
      throw new Error(`An embedding is required for ${strategy} retrieval`);
    }
    return timed(
      () =>
        similaritySearch({
          scope,
          embedding,
          documentIds,
          limit: vectorLimit,
        }),
      (milliseconds) => {
        diagnostics.vectorMs = milliseconds;
      }
    );
  };
  // A failing lexical branch must not fail the whole retrieval, but it is
  // recorded so an evaluation cannot silently report vector-only results.
  const searchLexical = (): Promise<LexicalSearchResult[]> =>
    timed(
      () =>
        lexicalSearch({
          scope,
          query,
          documentIds,
          limit: lexicalLimit,
        }),
      (milliseconds) => {
        diagnostics.lexicalMs = milliseconds;
      }
    ).catch((error: unknown) => {
      console.error("[Lexical Search Error]", error);
      diagnostics.lexicalError =
        error instanceof Error ? error.message : String(error);
      return [];
    });

  let vectorResults: VectorSearchResult[] = [];
  let lexicalResults: LexicalSearchResult[] = [];
  if (strategy === "hybrid") {
    [vectorResults, lexicalResults] = await Promise.all([
      searchVector(),
      searchLexical(),
    ]);
  } else if (strategy === "vector") {
    vectorResults = await searchVector();
  } else {
    lexicalResults = await searchLexical();
  }

  if (strategy !== "lexical") {
    diagnostics.vectorCount = vectorResults.length;
  }
  if (strategy !== "vector") {
    diagnostics.lexicalCount = lexicalResults.length;
  }
  console.log(
    `[Retrieval] Strategy: ${strategy}, vector: ${vectorResults.length}, lexical: ${lexicalResults.length}`
  );
  const rankedResults = [
    ...rankVectorResults(vectorResults),
    ...rankLexicalResults(lexicalResults),
  ];
  if (rankedResults.length === 0) {
    return [];
  }

  const fused = reciprocalRankFusion(rankedResults);
  const candidates = fused.slice(0, Math.max(limit * 2, 10));
  if (!useRerank) {
    return candidates.slice(0, limit);
  }

  const reranked = await timed(
    () =>
      rerankDocuments({
        query,
        documents: candidates,
        topK: limit,
        requireScores: minRerankScore !== null,
      }),
    (milliseconds) => {
      diagnostics.rerankMs = milliseconds;
    }
  );
  const relevant = applyRelevanceThreshold(reranked, minRerankScore);
  diagnostics.thresholdDropped = reranked.length - relevant.length;
  return relevant;
}
