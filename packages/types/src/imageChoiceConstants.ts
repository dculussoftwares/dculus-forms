// Leaf module (no imports) so schemas built at module load can use these without an import cycle.
// Holds the image choice field's pure rules; the ImageChoiceField class itself lives in index.ts.
//
// Answer: always a string[] of option labels (like a checkbox), whether the field allows one pick or
// several. One shape means switching "allow multiple" never orphans stored answers, and every
// consumer (conditions, filters, analytics, quiz, export) handles a single shape.

export const IMAGE_CHOICE_MIN_OPTIONS = 2;
export const IMAGE_CHOICE_MAX_OPTIONS = 12;
export const IMAGE_CHOICE_LABEL_MAX_LENGTH = 100;
export const IMAGE_CHOICE_IMAGE_URL_MAX_LENGTH = 2048;

/** An option image address: absolute http(s) only ('' when missing, blank or unsafe). */
export const normalizeOptionImageUrl = (input: unknown): string => {
  if (typeof input !== 'string') return '';
  const text = input.trim();
  if (text === '' || text.length > IMAGE_CHOICE_IMAGE_URL_MAX_LENGTH) return '';
  try {
    const url = new URL(text);
    return url.protocol === 'https:' || url.protocol === 'http:' ? text : '';
  } catch {
    return '';
  }
};

const toArray = (input: unknown): unknown[] => {
  if (Array.isArray(input)) return input;
  // A Y.Array handed in directly
  if (input && typeof (input as { toArray?: unknown }).toArray === 'function') {
    return (input as { toArray: () => unknown[] }).toArray();
  }
  return [];
};

/** Option labels (strings only) with one image address per label ('' = no image); arrays are always the same length. */
export const normalizeImageChoiceOptions = (
  options: unknown,
  optionImages: unknown
): { options: string[]; optionImages: string[] } => {
  const images = toArray(optionImages);
  const labels: string[] = [];
  const urls: string[] = [];
  // Pair by the original position, so dropping a non-string entry never shifts the images
  toArray(options).forEach((item, index) => {
    if (typeof item !== 'string') return;
    labels.push(item);
    urls.push(normalizeOptionImageUrl(images[index]));
  });
  return { options: labels, optionImages: urls };
};

/** The multiple flag as stored: only an explicit true turns it on. */
export const normalizeImageChoiceMultiple = (input: unknown): boolean => input === true;

export interface ImageChoiceConfig {
  options: string[];
  multiple: boolean;
}

/**
 * Whether `value` is a valid stored answer: an array of distinct existing option labels, at most one
 * unless the field allows several. An empty array is "no answer" and is handled by the caller.
 */
export const isImageChoiceAnswer = (value: unknown, config: ImageChoiceConfig): value is string[] => {
  if (!Array.isArray(value)) return false;
  if (value.length > (config.multiple ? config.options.length : 1)) return false;
  const seen = new Set<string>();
  for (const item of value) {
    if (typeof item !== 'string' || !config.options.includes(item) || seen.has(item)) return false;
    seen.add(item);
  }
  return true;
};

/** A stored answer read back as selected labels. Accepts a lone string (a radio-style value) too. */
export const readImageChoiceAnswer = (raw: unknown): string[] => {
  if (typeof raw === 'string') return raw === '' ? [] : [raw];
  return Array.isArray(raw) ? raw.filter((item): item is string => typeof item === 'string') : [];
};
