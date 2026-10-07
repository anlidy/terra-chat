/**
 * Decide whether a retrieved chunk contains a gold evidence passage.
 *
 * Exact substring matching alone failed on parsed PDFs: chunk boundaries cut
 * passages in half, and parsing changes tables, line breaks and spacing, so
 * correct chunks were scored as misses. The matcher therefore accepts:
 *   1. the normalized evidence as a substring of the normalized chunk;
 *   2. or a chunk covering at least 80% of the evidence tokens
 *      (only for evidence long enough for the ratio to be meaningful);
 *   3. or a chunk covering at least 90% of one evidence sentence with at
 *      least 8 tokens (a passage split across two chunks still counts).
 * Callers also require the chunk to come from a gold document.
 */

export const EVIDENCE_MATCHER =
  "fuzzy-v1 (substring | >=80% evidence tokens | >=90% of an 8+ token sentence)";

const WHOLE_COVERAGE = 0.8;
const SENTENCE_COVERAGE = 0.9;
const MIN_FUZZY_TOKENS = 5;
const MIN_SENTENCE_TOKENS = 8;

const HAN_RUN_RE = /\p{Script=Han}+/gu;
// Non-Han word runs only; \p{L} alone would glue "Hooks管理" into one word
const WORD_RE = /(?:(?!\p{Script=Han})[\p{L}\p{N}])+/gu;
const SENTENCE_END_RE = /(?<=[.!?。！？；;])\s*|\n+/u;

export function normalizeEvidenceText(value: string): string {
  return value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
}

/**
 * Words for Latin text; character bigrams for Chinese, which needs no
 * dictionary and tolerates segmentation differences.
 */
export function evidenceTokens(text: string): string[] {
  const lower = text.toLowerCase();
  const words = Array.from(lower.matchAll(WORD_RE), ([word]) => word);
  const bigrams = Array.from(lower.matchAll(HAN_RUN_RE), ([run]) => {
    const characters = Array.from(run);
    if (characters.length === 1) {
      return characters;
    }
    return characters
      .slice(0, -1)
      .map((character, index) => character + characters[index + 1]);
  }).flat();
  return [...words, ...bigrams];
}

function coverage(tokens: string[], available: Set<string>): number {
  if (tokens.length === 0) {
    return 0;
  }
  return tokens.filter((token) => available.has(token)).length / tokens.length;
}

export function matchesEvidence(content: string, evidence: string): boolean {
  const normalizedEvidence = normalizeEvidenceText(evidence);
  if (normalizedEvidence.length === 0) {
    return false;
  }
  if (normalizeEvidenceText(content).includes(normalizedEvidence)) {
    return true;
  }

  const available = new Set(evidenceTokens(content));
  const tokens = evidenceTokens(evidence);
  if (
    tokens.length >= MIN_FUZZY_TOKENS &&
    coverage(tokens, available) >= WHOLE_COVERAGE
  ) {
    return true;
  }
  return evidence.split(SENTENCE_END_RE).some((sentence) => {
    const sentenceTokens = evidenceTokens(sentence);
    return (
      sentenceTokens.length >= MIN_SENTENCE_TOKENS &&
      coverage(sentenceTokens, available) >= SENTENCE_COVERAGE
    );
  });
}
