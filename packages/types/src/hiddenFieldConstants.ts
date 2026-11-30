// Leaf module (no imports) so schemas built at module load can use these without an import cycle.
// Holds the hidden field's pure rules; the HiddenField class itself lives in index.ts.

/** Longest value a hidden field stores. Longer URL values are cut to this length by the viewer. */
export const HIDDEN_FIELD_MAX_LENGTH = 1000;

/** Longest URL parameter name a hidden field can listen to. */
export const HIDDEN_FIELD_PARAM_MAX_LENGTH = 64;

/** Letters, digits, `_`, `-` and `.` only, so the name never needs URL encoding. */
export const HIDDEN_FIELD_PARAM_PATTERN = /^[A-Za-z0-9_.-]+$/;

/**
 * Query parameters the viewer's own routes already use (the embed frame reads
 * these; see apps/form-viewer/src/lib/embedBridge.ts). A hidden field listening
 * to one of them would receive the embed's settings instead of the owner's value.
 */
export const RESERVED_PREFILL_PARAMS: readonly string[] = ['mode', 'bg', 'h', 'i', 'origin', 'close', 'preview'];

/** The usual campaign-tracking parameters, offered as one-click names in the builder. */
export const UTM_PARAM_NAMES: readonly string[] = [
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_term',
  'utm_content',
];

export const isReservedPrefillParam = (name: string): boolean =>
  RESERVED_PREFILL_PARAMS.includes(name.toLowerCase());

/**
 * The URL parameter name a hidden field reads, or undefined when the stored
 * value isn't usable (blank, too long, odd characters or reserved). Without a
 * name the field is filled by its id instead, so a bad value never breaks a form.
 */
export const normalizeHiddenParamName = (raw: unknown): string | undefined => {
  if (typeof raw !== 'string') return undefined;
  const name = raw.trim();
  if (
    !name ||
    name.length > HIDDEN_FIELD_PARAM_MAX_LENGTH ||
    !HIDDEN_FIELD_PARAM_PATTERN.test(name) ||
    isReservedPrefillParam(name)
  ) {
    return undefined;
  }
  return name;
};

/** Cuts a hidden field value to the stored maximum. */
export const clampHiddenFieldValue = (value: string): string =>
  value.length > HIDDEN_FIELD_MAX_LENGTH ? value.slice(0, HIDDEN_FIELD_MAX_LENGTH) : value;
