/**
 * GraphQL sends an unset value as `null`; the shared @dculus/types settings
 * and grade types model it as an absent (`undefined`) property. These turn a
 * query result into that shape at the boundary, so the rest of the viewer
 * reads one convention.
 */
export type NullsToUndefined<T> = T extends null
  ? undefined
  : T extends (infer U)[]
    ? NullsToUndefined<U>[]
    : T extends Record<string, unknown>
      ? { [K in keyof T]: NullsToUndefined<T[K]> }
      : T;

export function withoutNulls<T>(value: T): NullsToUndefined<T> {
  if (value === null) return undefined as NullsToUndefined<T>;
  if (Array.isArray(value)) return value.map(withoutNulls) as NullsToUndefined<T>;
  if (typeof value === 'object' && value !== undefined && Object.getPrototypeOf(value) === Object.prototype) {
    const result: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) result[key] = withoutNulls(item);
    return result as NullsToUndefined<T>;
  }
  return value as NullsToUndefined<T>;
}
