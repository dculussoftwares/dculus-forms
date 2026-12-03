/**
 * Field Value Formatters
 *
 * Centralized utilities for formatting form field values for display.
 * This module provides consistent formatting across responses, exports, and analytics.
 *
 * Usage:
 * ```typescript
 * import { formatFieldValue, formatDateFieldValue, formatCheckboxFieldValue } from '@dculus/utils';
 *
 * const displayValue = formatFieldValue(rawValue, FieldType.DATE_FIELD);
 * const dateString = formatDateFieldValue(timestamp);
 * ```
 */

import { FieldType, formatAddressValue, formatRankingValue, formatSliderValue, formatYesNoValue } from '@dculus/types';
import { parsePhoneNumberFromString } from 'libphonenumber-js/max';

/**
 * Formats a timestamp into a localized date string
 *
 * @param value - Timestamp (number or string) or Date object
 * @param locale - Optional locale string (e.g., 'en-US', 'fr-FR')
 * @param options - Optional Intl.DateTimeFormatOptions
 * @returns Formatted date string or 'Invalid date' if parsing fails
 *
 * @example
 * ```typescript
 * formatDateFieldValue(1609459200000); // '1/1/2021' (depends on locale)
 * formatDateFieldValue('1609459200000', 'en-US'); // '1/1/2021'
 * formatDateFieldValue(new Date(2021, 0, 1)); // '1/1/2021'
 * ```
 */
export const formatDateFieldValue = (
  value: any,
  locale?: string,
  options?: Intl.DateTimeFormatOptions
): string => {
  if (value === null || value === undefined || value === '') return '';

  try {
    // Parse timestamp from various formats
    // Only parseInt if value is a purely numeric string (Unix timestamp), not an ISO date string
    const timestamp =
      typeof value === 'string' && /^\d+$/.test(value.trim())
        ? parseInt(value, 10)
        : value;
    const date = timestamp instanceof Date ? timestamp : new Date(timestamp);

    // Check if date is valid
    if (isNaN(date.getTime())) {
      return 'Invalid date';
    }

    // Use Intl.DateTimeFormat for locale-aware formatting
    return date.toLocaleDateString(locale, options);
  } catch {
    return 'Invalid date';
  }
};

/**
 * Formats a checkbox field value (array) into a comma-separated string
 *
 * @param value - Array of selected values or single value
 * @param separator - Optional separator (default: ', ')
 * @returns Comma-separated string or empty string
 *
 * @example
 * ```typescript
 * formatCheckboxFieldValue(['Option 1', 'Option 2']); // 'Option 1, Option 2'
 * formatCheckboxFieldValue('Single Value'); // 'Single Value'
 * formatCheckboxFieldValue([]); // ''
 * ```
 */
export const formatCheckboxFieldValue = (
  value: any,
  separator: string = ', '
): string => {
  if (value === null || value === undefined) return '';

  if (Array.isArray(value)) {
    // filter(Boolean) would drop 0 and false which are valid checkbox values
    return value.filter((v) => v !== null && v !== undefined).join(separator);
  }

  return String(value);
};

/**
 * Formats a select field value (can be single or multiple)
 *
 * @param value - Selected value(s) - string or array
 * @param separator - Optional separator (default: ', ')
 * @returns Formatted string
 *
 * @example
 * ```typescript
 * formatSelectFieldValue('Option 1'); // 'Option 1'
 * formatSelectFieldValue(['Option 1', 'Option 2']); // 'Option 1, Option 2'
 * ```
 */
export const formatSelectFieldValue = (
  value: any,
  separator: string = ', '
): string => {
  if (value === null || value === undefined) return '';

  if (Array.isArray(value)) {
    return value.filter((v) => v !== null && v !== undefined).join(separator);
  }

  return String(value);
};

/**
 * Formats a number field value with optional precision and locale
 *
 * @param value - Numeric value to format
 * @param locale - Optional locale string
 * @param options - Optional Intl.NumberFormatOptions
 * @returns Formatted number string
 *
 * @example
 * ```typescript
 * formatNumberFieldValue(1234.567); // '1234.567'
 * formatNumberFieldValue(1234.567, 'en-US', { maximumFractionDigits: 2 }); // '1234.57'
 * formatNumberFieldValue(1234.567, 'de-DE'); // '1234,567'
 * ```
 */
export const formatNumberFieldValue = (
  value: any,
  locale?: string,
  options?: Intl.NumberFormatOptions
): string => {
  if (value === null || value === undefined || value === '') return '';

  const numValue = typeof value === 'string' ? parseFloat(value) : value;

  if (isNaN(numValue)) {
    return String(value);
  }

  // Use Intl.NumberFormat for locale-aware formatting
  if (locale || options) {
    return numValue.toLocaleString(locale, options);
  }

  return String(numValue);
};

/**
 * Formats an email field value (trims and lowercases)
 *
 * @param value - Email string
 * @returns Formatted email string
 *
 * @example
 * ```typescript
 * formatEmailFieldValue('  User@Example.COM  '); // 'user@example.com'
 * ```
 */
export const formatEmailFieldValue = (value: any): string => {
  if (value === null || value === undefined || value === '') return '';

  return String(value).trim().toLowerCase();
};

/**
 * Formats a phone number field value (stored as a plain E.164 string, e.g.
 * "+14155552671") into a spaced international format for display, e.g.
 * "+1 415-555-2671". Falls back to the raw stored string when it can't be
 * parsed (e.g. legacy/malformed data), so display never throws or blanks out.
 *
 * @param value - E.164 phone number string
 * @returns Formatted international phone number string
 *
 * @example
 * ```typescript
 * formatPhoneFieldValue('+14155552671'); // '+1 415-555-2671'
 * ```
 */
export const formatPhoneFieldValue = (value: any): string => {
  if (value === null || value === undefined || value === '') return '';

  const raw = String(value);
  const parsed = parsePhoneNumberFromString(raw);
  return parsed ? parsed.formatInternational() : raw;
};

/**
 * Formats a text field value (trims whitespace)
 *
 * @param value - Text string
 * @param maxLength - Optional maximum length before truncation
 * @returns Formatted text string
 *
 * @example
 * ```typescript
 * formatTextFieldValue('  Hello World  '); // 'Hello World'
 * formatTextFieldValue('Very long text...', 10); // 'Very long ...'
 * ```
 */
export const formatTextFieldValue = (
  value: any,
  maxLength?: number
): string => {
  if (value === null || value === undefined || value === '') return '';

  const stringValue = String(value).trim();

  if (maxLength && stringValue.length > maxLength) {
    // Guard: when maxLength < 4, substring(0, negative) would produce '...' which exceeds the limit
    return stringValue.substring(0, Math.max(0, maxLength - 3)) + '...';
  }

  return stringValue;
};

/**
 * Generic field value formatter that automatically handles different field types
 *
 * @param value - Raw field value from response data
 * @param fieldType - FieldType enum value
 * @param options - Optional formatting options
 * @returns Formatted string ready for display
 *
 * @example
 * ```typescript
 * formatFieldValue(1609459200000, FieldType.DATE_FIELD); // '1/1/2021'
 * formatFieldValue(['A', 'B'], FieldType.CHECKBOX_FIELD); // 'A, B'
 * formatFieldValue('hello@example.com', FieldType.EMAIL_FIELD); // 'hello@example.com'
 * ```
 */
export const formatFieldValue = (
  value: any,
  fieldType: FieldType,
  options?: {
    locale?: string;
    separator?: string;
    maxLength?: number;
    dateOptions?: Intl.DateTimeFormatOptions;
    numberOptions?: Intl.NumberFormatOptions;
  }
): string => {
  // Handle null/undefined
  if (value === null || value === undefined) return '';

  switch (fieldType) {
    case FieldType.CHECKBOX_FIELD:
    case FieldType.IMAGE_CHOICE_FIELD:
      // Image choice stores option labels as an array, exactly like a checkbox
      return formatCheckboxFieldValue(value, options?.separator);

    case FieldType.SLIDER_FIELD:
      return formatSliderValue(value) || String(value);

    case FieldType.SIGNATURE_FIELD:
      // The answer is a stored key (the image itself is shown by the response viewer, PDF and file exports)
      return Array.isArray(value) ? (value.length === 0 ? '' : 'Signed') : String(value);

    case FieldType.MATRIX_FIELD:
      // This formatter only knows the type, so it can't name rows/columns; field-aware surfaces use
      // formatMatrixAnswer(config, value) from @dculus/types. Never show "[object Object]".
      return value && typeof value === 'object' && !Array.isArray(value)
        ? `${Object.keys(value).length} answered`
        : '';

    case FieldType.FILE_UPLOAD_FIELD:
      // Display the number of files uploaded (values are R2 file keys)
      if (Array.isArray(value)) {
        return value.length === 0
          ? ''
          : `${value.length} file${value.length > 1 ? 's' : ''} uploaded`;
      }
      return String(value);

    case FieldType.DATE_FIELD:
      return formatDateFieldValue(value, options?.locale, options?.dateOptions);

    case FieldType.SELECT_FIELD:
      return formatSelectFieldValue(value, options?.separator);

    case FieldType.NUMBER_FIELD:
      return formatNumberFieldValue(
        value,
        options?.locale,
        options?.numberOptions
      );

    case FieldType.RATING_FIELD: {
      // Plain number ("4"); the "4 / 5" display is a response-table concern.
      if (typeof value === 'string' ? value.trim() === '' : typeof value !== 'number') return '';
      const ratingValue = Number(value);
      return Number.isFinite(ratingValue) ? String(ratingValue) : '';
    }

    case FieldType.EMAIL_FIELD:
      return formatEmailFieldValue(value);

    case FieldType.PHONE_NUMBER_FIELD:
      return formatPhoneFieldValue(value);

    case FieldType.TEXT_INPUT_FIELD:
    case FieldType.TEXT_AREA_FIELD:
      return formatTextFieldValue(value, options?.maxLength);

    case FieldType.URL_FIELD:
      // Stored as a normalized address: shown as is
      return String(value);

    case FieldType.TIME_FIELD:
      // Stored "HH:mm" (24h); the table, export and PDF show the same stable text
      return typeof value === 'string' ? value : '';

    case FieldType.YES_NO_FIELD:
      // Stored 'yes' | 'no'. This formatter only knows the type, so custom labels
      // (a viewer/builder-only setting) are not applied here.
      return formatYesNoValue(value) || String(value);

    case FieldType.ADDRESS_FIELD:
      // Stored as an object of parts: one line, in display order
      return formatAddressValue(value);

    case FieldType.RANKING_FIELD:
      // Stored as the options in rank order: "A > B > C"
      return formatRankingValue(value);

    case FieldType.RADIO_FIELD:
      return String(value);

    case FieldType.RICH_TEXT_FIELD:
      // For rich text, return raw HTML or strip tags based on context
      return String(value);

    case FieldType.GRID_FIELD:
      // Layout container: holds no value
      return '';

    default:
      return String(value);
  }
};

/**
 * Formats multiple field values at once for a response object
 *
 * @param responseData - Object containing field IDs and their values
 * @param fieldTypeMap - Map of field IDs to their FieldType values
 * @param options - Optional formatting options
 * @returns Object with formatted values
 *
 * @example
 * ```typescript
 * const formatted = formatResponseData(
 *   { field1: ['A', 'B'], field2: 1609459200000 },
 *   { field1: FieldType.CHECKBOX_FIELD, field2: FieldType.DATE_FIELD }
 * );
 * // { field1: 'A, B', field2: '1/1/2021' }
 * ```
 */
export const formatResponseData = (
  responseData: Record<string, any>,
  fieldTypeMap: Record<string, FieldType>,
  options?: {
    locale?: string;
    separator?: string;
    maxLength?: number;
  }
): Record<string, string> => {
  const formatted: Record<string, string> = {};

  Object.keys(responseData).forEach((fieldId) => {
    const value = responseData[fieldId];
    const fieldType = fieldTypeMap[fieldId];

    if (fieldType) {
      formatted[fieldId] = formatFieldValue(value, fieldType, options);
    } else {
      formatted[fieldId] = String(value || '');
    }
  });

  return formatted;
};

/**
 * Parses a formatted value back to its original format (useful for editing)
 *
 * @param formattedValue - Formatted string value
 * @param fieldType - FieldType enum value
 * @returns Parsed value in original format
 *
 * @example
 * ```typescript
 * parseFormattedValue('A, B', FieldType.CHECKBOX_FIELD); // ['A', 'B']
 * parseFormattedValue('1/1/2021', FieldType.DATE_FIELD); // Date object
 * ```
 */
export const parseFormattedValue = (
  formattedValue: string,
  fieldType: FieldType
): any => {
  if (
    formattedValue === null ||
    formattedValue === undefined ||
    formattedValue === ''
  ) {
    return null;
  }

  switch (fieldType) {
    case FieldType.CHECKBOX_FIELD:
    case FieldType.SELECT_FIELD:
      // Split comma-separated values back into array
      return formattedValue
        .split(',')
        .map((v) => v.trim())
        .filter(Boolean);

    case FieldType.FILE_UPLOAD_FIELD:
    case FieldType.SIGNATURE_FIELD:
      // File upload values are stored as arrays of R2 keys, not parsed from display strings
      return [];

    case FieldType.MATRIX_FIELD:
      return {};

    case FieldType.DATE_FIELD:
      // Parse date string back to Date object
      return new Date(formattedValue);

    case FieldType.NUMBER_FIELD: {
      // Parse number from string
      const numValue = parseFloat(formattedValue);
      return isNaN(numValue) ? null : numValue;
    }

    case FieldType.RATING_FIELD: {
      const ratingValue = parseFloat(formattedValue);
      return isNaN(ratingValue) ? null : ratingValue;
    }

    case FieldType.PHONE_NUMBER_FIELD: {
      // Convert a display-formatted number (e.g. "+1 415-555-2671") back to
      // the stored E.164 shape (e.g. "+14155552671"); falls back to the raw
      // input when it can't be parsed.
      const parsed = parsePhoneNumberFromString(formattedValue);
      return parsed ? parsed.number : formattedValue;
    }

    default:
      return formattedValue;
  }
};

/**
 * Whether a stored response value counts as an answer. `null`, `undefined`,
 * empty strings and empty arrays (an untouched checkbox or file upload) do not.
 * Mirrors the emptiness rule of the backend's per-field response count query.
 */
export const hasResponseValue = (value: unknown): boolean =>
  value !== null &&
  value !== undefined &&
  value !== '' &&
  !(Array.isArray(value) && value.length === 0) &&
  // an empty object (an unanswered matrix) is no answer either
  !(typeof value === 'object' && !Array.isArray(value) && Object.keys(value as object).length === 0);
