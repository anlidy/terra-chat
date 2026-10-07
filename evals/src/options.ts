/** CLI option parsers shared by the retrieval and real-evaluation runners. */

export function parsePositiveInteger(
  value: string | undefined,
  name: string
): number | undefined {
  if (value === undefined) {
    return undefined;
  }
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) {
    throw new Error(`--${name} must be a positive integer`);
  }
  return parsed;
}

export function parseMinRerankScore(value: string | undefined): number | null {
  if (value === undefined) {
    return null;
  }
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > 1) {
    throw new Error("--min-rerank-score must be between 0 and 1");
  }
  return parsed;
}
