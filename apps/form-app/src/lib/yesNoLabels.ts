import { isYesNoValue, normalizeYesNoLabel } from '@dculus/types';

/** The translated "Yes" / "No" shown when a Yes/No field has no custom button label. */
export interface YesNoLabelDefaults {
  yes: string;
  no: string;
}

interface YesNoLabelSource {
  yesLabel?: unknown;
  noLabel?: unknown;
}

/**
 * The two button labels for the builder's own UI. The author's labels win; a blank one falls
 * back to the translated default instead of the English constant in @dculus/types.
 */
export const localizedYesNoLabels = (
  field: YesNoLabelSource | null | undefined,
  defaults: YesNoLabelDefaults
): YesNoLabelDefaults => ({
  yes: normalizeYesNoLabel(field?.yesLabel) ?? defaults.yes,
  no: normalizeYesNoLabel(field?.noLabel) ?? defaults.no,
});

/** The label for a stored 'yes' / 'no' answer ('' for an empty or unknown one). */
export const formatLocalizedYesNo = (
  value: unknown,
  field: YesNoLabelSource | null | undefined,
  defaults: YesNoLabelDefaults
): string => (isYesNoValue(value) ? localizedYesNoLabels(field, defaults)[value] : '');
