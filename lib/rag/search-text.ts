import { cut, cut_for_search as cutForSearch } from "jieba-wasm";

/**
 * Shared tokenizer for PostgreSQL full-text search.
 *
 * PostgreSQL's `simple` parser does not segment Chinese, so a whole run of Han
 * characters would become one lexeme. Chunks are therefore segmented in the
 * application with jieba before indexing, and queries are segmented the same
 * way, so both sides produce comparable lexemes.
 */

const HAN_RE = /\p{Script=Han}/u;
// Han runs and non-Han word runs are separate tokens. \p{L} also matches Han,
// so without the lookahead "Hooks管理" or "30台" became one token and jieba
// split the Latin letters and digits into single characters.
const TOKEN_RE = /\p{Script=Han}+|(?:(?!\p{Script=Han})[\p{L}\p{N}])+/gu;

// Function words that match almost every chunk and only add noise to an OR
// query. Kept deliberately short: content words must never be dropped.
const STOP_WORDS = new Set([
  "a",
  "an",
  "and",
  "are",
  "as",
  "at",
  "be",
  "by",
  "did",
  "do",
  "does",
  "for",
  "from",
  "had",
  "has",
  "have",
  "how",
  "in",
  "is",
  "it",
  "its",
  "of",
  "on",
  "or",
  "that",
  "the",
  "this",
  "to",
  "was",
  "were",
  "what",
  "when",
  "where",
  "which",
  "who",
  "why",
  "with",
  "的",
  "了",
  "是",
  "在",
  "和",
  "与",
  "及",
  "或",
  "吗",
  "呢",
  "吧",
  "啊",
  "哪些",
  "哪个",
  "哪里",
  "什么",
  "多少",
  "怎么",
  "如何",
  "为什么",
  "是否",
]);

function segment(
  text: string,
  segmenter: (run: string, hmm: boolean) => string[]
) {
  return Array.from(text.matchAll(TOKEN_RE), ([token]) => token)
    .flatMap((token) => (HAN_RE.test(token) ? segmenter(token, true) : [token]))
    .map((token) => token.toLowerCase().trim())
    .filter((token) => token.length > 0);
}

/**
 * Tokens for a search query: exact jieba segmentation, without stop words,
 * deduplicated in first-seen order.
 */
export function tokenizeQuery(query: string): string[] {
  return [
    ...new Set(segment(query, cut).filter((token) => !STOP_WORDS.has(token))),
  ];
}

/**
 * Text stored next to a chunk for full-text indexing. `cutForSearch` also
 * emits the shorter words inside long compounds (工作日 → 工作, 工作日), so a
 * query segmented either way can still match.
 */
export function buildSearchText(content: string): string {
  return segment(content, cutForSearch).join(" ");
}

/**
 * Tokens used to score lexical overlap outside the database (the heuristic
 * reranker). Same segmentation as queries, stop words removed.
 */
export function tokenizeForOverlap(text: string): string[] {
  return segment(text, cut).filter((token) => !STOP_WORDS.has(token));
}
