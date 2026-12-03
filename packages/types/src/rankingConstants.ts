// Leaf module (no imports) so schemas built at module load can use these without an import cycle.
// Holds the ranking field's pure rules; the RankingField class itself lives in index.ts.

export const RANKING_MIN_OPTIONS = 2;
export const RANKING_MAX_OPTIONS = 20;

/**
 * The options as plain text. The stored answer is the option labels in rank order (first = best),
 * the same label convention radio and checkbox use. A blank option is dropped.
 */
export const normalizeRankingOptions = (input: unknown): string[] =>
  Array.isArray(input)
    ? input
        .filter((option): option is string => typeof option === 'string' && option.trim() !== '')
        .slice(0, RANKING_MAX_OPTIONS)
    : [];

const tally = (items: readonly string[]): Map<string, number> => {
  const counts = new Map<string, number>();
  for (const item of items) counts.set(item, (counts.get(item) ?? 0) + 1);
  return counts;
};

/**
 * True when `value` lists every one of the field's options exactly once (a full ranking), in any
 * order. Compared as a multiset so a field that happens to hold two equal options still works.
 * A ranking is always complete: a partial one is rejected, not repaired.
 */
export const isCompleteRanking = (value: unknown, options: unknown): value is string[] => {
  const expected = normalizeRankingOptions(options);
  if (!Array.isArray(value) || value.length !== expected.length || value.length === 0) return false;
  if (value.some((item) => typeof item !== 'string')) return false;
  const have = tally(value as string[]);
  for (const [option, count] of tally(expected)) {
    if (have.get(option) !== count) return false;
  }
  return true;
};

/** The stored ranking when it is still a full ranking of the current options, otherwise [] (unranked). */
export const normalizeRankingValue = (value: unknown, options: unknown): string[] =>
  isCompleteRanking(value, options) ? [...value] : [];

/** The top-ranked option, or '' when the field is unranked. */
export const getRankedFirst = (value: unknown): string =>
  Array.isArray(value) && typeof value[0] === 'string' ? value[0] : '';

/** "A > B > C": one line for tables, exports, emails and PDFs. */
export const formatRankingValue = (value: unknown, separator = ' > '): string =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string').join(separator) : '';
