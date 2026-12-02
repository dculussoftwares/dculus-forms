// Leaf module (no imports) so schemas built at module load can use these without an import cycle.
// Holds the yes/no field's pure rules; the YesNoField class itself lives in index.ts.

/** The two stored answers. Labels are display only, so renaming one never orphans an answer. */
export const YES_NO_VALUES = ['yes', 'no'] as const;
export type YesNoValue = (typeof YES_NO_VALUES)[number];

export const YES_NO_LABEL_MAX_LENGTH = 40;
export const DEFAULT_YES_LABEL = 'Yes';
export const DEFAULT_NO_LABEL = 'No';

export const isYesNoValue = (value: unknown): value is YesNoValue => value === 'yes' || value === 'no';

/** A custom label, trimmed and capped; undefined when blank or not text. */
export const normalizeYesNoLabel = (input: unknown): string | undefined => {
  if (typeof input !== 'string') return undefined;
  const text = input.trim().slice(0, YES_NO_LABEL_MAX_LENGTH);
  return text === '' ? undefined : text;
};

/** The two button labels, falling back to "Yes" and "No". */
export const getYesNoLabels = (
  input: { yesLabel?: unknown; noLabel?: unknown } | null | undefined
): { yes: string; no: string } => ({
  yes: normalizeYesNoLabel(input?.yesLabel) ?? DEFAULT_YES_LABEL,
  no: normalizeYesNoLabel(input?.noLabel) ?? DEFAULT_NO_LABEL,
});

/** The label shown for a stored answer ('' for an empty or unknown one). */
export const formatYesNoValue = (
  value: unknown,
  labels?: { yesLabel?: unknown; noLabel?: unknown } | null
): string => {
  if (!isYesNoValue(value)) return '';
  const { yes, no } = getYesNoLabels(labels);
  return value === 'yes' ? yes : no;
};
