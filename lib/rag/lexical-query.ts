import { tokenizeQuery } from "./search-text";

const MAX_QUERY_TERMS = 32;

function quoteLexeme(word: string): string {
  return `'${word.replaceAll("'", "''")}'`;
}

/**
 * Build a PostgreSQL tsquery string from user input.
 *
 * Terms are OR-ed: a natural-language question almost never has every word in
 * one chunk, so AND returned nothing for most real queries. Ranking with
 * `ts_rank_cd` still puts chunks that match more terms first.
 */
export function buildTsQuery(query: string): string {
  return tokenizeQuery(query)
    .slice(0, MAX_QUERY_TERMS)
    .map(quoteLexeme)
    .join(" | ");
}
