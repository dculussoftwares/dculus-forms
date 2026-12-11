/**
 * Project a values object onto a set of field ids (card mode "virtual page").
 * With no scope the input is returned untouched (same reference), so callers
 * that never pass a scope keep their exact behaviour.
 */
export const projectToScope = <T extends Record<string, any>>(
  values: T | undefined | null,
  scope?: readonly string[]
): T => {
  if (!scope || !values) return values as T;
  const out: Record<string, any> = {};
  for (const key of scope) {
    if (Object.prototype.hasOwnProperty.call(values, key)) out[key] = values[key];
  }
  return out as T;
};
