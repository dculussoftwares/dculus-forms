// Leaf module (no imports) so schemas built at module load can use these without an import cycle.
// Holds the address field's pure rules; the AddressField class itself lives in index.ts.

/** Sub-parts of an address, in the order they are shown, joined and exported. */
export const ADDRESS_PARTS = ['line1', 'line2', 'city', 'state', 'postalCode', 'country'] as const;
export type AddressPart = (typeof ADDRESS_PARTS)[number];

/** The stored answer: only the shown parts, each a trimmed string. An unanswered field is ''. */
export type AddressValue = Partial<Record<AddressPart, string>>;

export const ADDRESS_PART_MAX_LENGTH: Record<AddressPart, number> = {
  line1: 200,
  line2: 200,
  city: 100,
  state: 100,
  postalCode: 20,
  country: 100,
};

export const ADDRESS_DEFAULT_COUNTRY_MAX_LENGTH = ADDRESS_PART_MAX_LENGTH.country;

/** What a new field asks for: a street, a city and a country; the rest is optional. */
export const DEFAULT_ADDRESS_REQUIRED_PARTS: readonly AddressPart[] = ['line1', 'city', 'country'];

export interface AddressConfig {
  shownParts: AddressPart[];
  requiredParts: AddressPart[];
  defaultCountry?: string;
}

export const isAddressPart = (value: unknown): value is AddressPart =>
  typeof value === 'string' && (ADDRESS_PARTS as readonly string[]).includes(value);

const toPartList = (input: unknown): AddressPart[] | null => {
  if (!Array.isArray(input)) return null;
  const wanted = new Set(input.filter(isAddressPart));
  // Canonical order, no duplicates, whatever order the stored list had
  return ADDRESS_PARTS.filter((part) => wanted.has(part));
};

/**
 * The effective sub-part settings. Never throws: a missing or corrupt stored list shows every part,
 * a required part that is not shown is dropped (it could never be filled in), and the default
 * country is trimmed and capped. Shared by the widget, client and server validation and the class.
 */
export const normalizeAddressConfig = (
  input: { shownParts?: unknown; requiredParts?: unknown; defaultCountry?: unknown } | null | undefined
): AddressConfig => {
  const shown = toPartList(input?.shownParts);
  const shownParts = shown && shown.length > 0 ? shown : [...ADDRESS_PARTS];
  const required = toPartList(input?.requiredParts) ?? [];
  const requiredParts = required.filter((part) => shownParts.includes(part));
  const country =
    typeof input?.defaultCountry === 'string'
      ? input.defaultCountry.trim().slice(0, ADDRESS_DEFAULT_COUNTRY_MAX_LENGTH)
      : '';
  return {
    shownParts,
    requiredParts,
    ...(country && shownParts.includes('country') ? { defaultCountry: country } : {}),
  };
};

export const isAddressObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const partText = (value: unknown, part: AddressPart): string => {
  if (!isAddressObject(value)) return '';
  const raw = value[part];
  return typeof raw === 'string' ? raw.trim() : '';
};

/** True for '', null, undefined and an object whose parts are all blank. */
export const isEmptyAddressValue = (value: unknown): boolean => {
  if (value === undefined || value === null || value === '') return true;
  if (!isAddressObject(value)) return false;
  return Object.values(value).every((part) => typeof part === 'string' && part.trim() === '');
};

/** The non-blank parts in display order. */
export const getAddressPartTexts = (value: unknown): string[] =>
  ADDRESS_PARTS.map((part) => partText(value, part)).filter((text) => text !== '');

/** One line of text ("1 Main St, Chennai, 600001, India"); '' when there is nothing to show. */
export const formatAddressValue = (value: unknown, separator = ', '): string =>
  getAddressPartTexts(value).join(separator);

/**
 * What the widget (and the final submit step) stores: only the shown parts, trimmed and capped,
 * or '' when nothing was entered. Never throws.
 */
export const normalizeAddressValue = (
  value: unknown,
  shownParts: readonly AddressPart[] = ADDRESS_PARTS
): AddressValue | '' => {
  if (!isAddressObject(value)) return '';
  const result: AddressValue = {};
  for (const part of ADDRESS_PARTS) {
    if (!shownParts.includes(part)) continue;
    const text = partText(value, part).slice(0, ADDRESS_PART_MAX_LENGTH[part]);
    if (text) result[part] = text;
  }
  return Object.keys(result).length > 0 ? result : '';
};

export type AddressIssue =
  | { code: 'type' }
  | { code: 'unknownPart'; part: string }
  | { code: 'tooLong'; part: AddressPart; max: number }
  | { code: 'required' }
  | { code: 'missingPart'; part: AddressPart };

/**
 * Checks an answer against the field's settings with no coercion: the value is stored exactly as
 * sent. An empty answer is fine unless the field is required; a partly filled one must still have
 * every required part. Returns the first problem, or null.
 */
export const getAddressIssue = (
  value: unknown,
  config: { shownParts?: unknown; requiredParts?: unknown },
  required: boolean
): AddressIssue | null => {
  const { shownParts, requiredParts } = normalizeAddressConfig(config);
  if (isEmptyAddressValue(value)) return required ? { code: 'required' } : null;
  if (!isAddressObject(value)) return { code: 'type' };
  for (const [key, part] of Object.entries(value)) {
    if (!isAddressPart(key) || !shownParts.includes(key)) return { code: 'unknownPart', part: key };
    if (typeof part !== 'string') return { code: 'type' };
    if (part.length > ADDRESS_PART_MAX_LENGTH[key]) {
      return { code: 'tooLong', part: key, max: ADDRESS_PART_MAX_LENGTH[key] };
    }
  }
  for (const part of requiredParts) {
    if (partText(value, part) === '') return { code: 'missingPart', part };
  }
  return null;
};

/** Part names for plain-English messages (the visible box labels are the widget's own, translatable text). */
export const ADDRESS_PART_NAMES: Record<AddressPart, string> = {
  line1: 'address line 1',
  line2: 'address line 2',
  city: 'city',
  state: 'state or region',
  postalCode: 'postal code',
  country: 'country',
};

/** The reason an answer was rejected, without the field's label ("is missing the city"). */
export const describeAddressIssue = (issue: AddressIssue): string => {
  switch (issue.code) {
    case 'required':
      return 'is required';
    case 'missingPart':
      return `is missing the ${ADDRESS_PART_NAMES[issue.part]}`;
    case 'tooLong':
      return `the ${ADDRESS_PART_NAMES[issue.part]} cannot exceed ${issue.max} characters`;
    case 'unknownPart':
      return 'contains a part that is not part of this address';
    default:
      return 'must be an address with text parts';
  }
};
