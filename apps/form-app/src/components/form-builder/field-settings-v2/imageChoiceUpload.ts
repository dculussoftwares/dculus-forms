/**
 * An image upload takes a while, and the options list can change underneath it (an option is
 * removed, or another field is selected). This finds where the finished picture belongs now,
 * or returns -1 when it should be dropped.
 *
 * @param startIndex  the option's position when the upload began
 * @param startLabel  the option's name when the upload began
 * @param options     the option names right now
 * @param sameField   whether the field being edited is still the one the upload started on
 */
export function resolveUploadTarget(
  startIndex: number,
  startLabel: string,
  options: readonly string[],
  sameField: boolean
): number {
  if (!sameField) return -1;
  // Unchanged position: the common case, and the only unambiguous one for blank names
  if (options[startIndex] === startLabel) return startIndex;
  if (startLabel === '') return -1;
  const matches = options.reduce<number[]>((acc, label, i) => (label === startLabel ? [...acc, i] : acc), []);
  return matches.length === 1 ? matches[0] : -1;
}
