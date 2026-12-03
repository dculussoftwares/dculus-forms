/**
 * Utility functions for substituting field ID mentions with actual user response values
 * in rich text content (typically for thank you messages)
 */
import {
  FieldType,
  formatAddressValue,
  formatMatrixAnswer,
  formatRankingValue,
  normalizeMatrixConfig,
  resolveLabelForDisplay,
} from '@dculus/types';

type MentionSchema = { pages?: Array<{ fields?: any[] } | null | undefined> } | null | undefined;

/**
 * The text a mention shows for one answer. Matrix answers are `{ rowId: columnId }` objects and a
 * signature answer is a private storage key, so neither can be printed raw: a matrix reads
 * "Row: Column; ..." and a signature reads "Signed" (the same wording the display formatters use).
 * An address reads as one joined line and a ranking as "A > B > C".
 */
function mentionValueToString(value: unknown, field: any): string {
  if (field?.type === FieldType.MATRIX_FIELD) return formatMatrixAnswer(normalizeMatrixConfig(field), value);
  if (field?.type === FieldType.ADDRESS_FIELD) return formatAddressValue(value);
  if (field?.type === FieldType.RANKING_FIELD) return formatRankingValue(value);
  if (field?.type === FieldType.SIGNATURE_FIELD) {
    return Array.isArray(value) ? (value.length === 0 ? '' : 'Signed') : value ? 'Signed' : '';
  }
  if (field?.type === FieldType.FILE_UPLOAD_FIELD && Array.isArray(value)) {
    return value.length === 0 ? '' : `${value.length} file${value.length > 1 ? 's' : ''} uploaded`;
  }
  // No schema to say otherwise: never print "[object Object]"
  if (value && typeof value === 'object' && !Array.isArray(value)) return '';
  return String(value);
}

function indexFields(schema: MentionSchema): Map<string, any> {
  const fields = new Map<string, any>();
  for (const page of schema?.pages ?? []) {
    for (const field of page?.fields ?? []) {
      if (field?.id) fields.set(field.id, field);
    }
  }
  return fields;
}

/**
 * Substitutes field ID mentions in HTML content with actual user response values
 *
 * @param html - HTML content containing mentions like <span data-beautiful-mention="true" data-value="field-id">@field-id</span> or simple placeholders like {{field-id}}
 * @param responses - User responses as key-value pairs where key is field ID and value is the response
 * @param fieldLabels - Optional mapping of field IDs to human-readable labels for fallback display
 * @returns HTML with mentions replaced by actual values
 *
 * @example
 * ```typescript
 * const html = '<p>Dear <span data-beautiful-mention="true" data-value="first-name">@first-name</span>,</p>';
 * const responses = { 'first-name': 'John' };
 * const result = substituteMentions(html, responses);
 * // Result: '<p>Dear John,</p>'
 *
 * // Also supports simple placeholders:
 * const template = 'Hello {{name}}! Welcome to {{company}}.';
 * const data = { name: 'John', company: 'Acme Corp' };
 * const result2 = substituteMentions(template, data);
 * // Result: 'Hello John! Welcome to Acme Corp.'
 * ```
 */
export function substituteMentions(
  html: string,
  responses: Record<string, any>,
  fieldLabels?: Record<string, string>,
  formSchema?: MentionSchema
): string {
  if (!html) return html;
  const fieldsById = indexFields(formSchema);

  let result = html;

  const fallbackFor = (fieldId: string): string =>
    escapeHtml(fieldLabels && fieldLabels[fieldId] ? `[${fieldLabels[fieldId]}]` : `[${fieldId}]`);

  // First, handle simple placeholder substitution {{field-id}}
  // Use non-greedy quantifier with limit to prevent ReDoS
  const placeholderRegex = /\{\{([^}]{1,500})\}\}/g;
  result = result.replace(placeholderRegex, (match, fieldId) => {
    const responseValue = responses[fieldId];

    if (responseValue !== undefined && responseValue !== null && responseValue !== '') {
      // Convert response value to string and escape HTML special characters
      const valueStr = mentionValueToString(responseValue, fieldsById.get(fieldId));
      return valueStr === '' ? fallbackFor(fieldId) : escapeHtml(valueStr);
    }

    // Fallback: try to show field label if available
    if (fieldLabels && fieldLabels[fieldId]) {
      const labelFallback = `[${fieldLabels[fieldId]}]`;
      return escapeHtml(labelFallback);
    }

    // Final fallback: show field ID in brackets
    const fieldIdFallback = `[${fieldId}]`;
    return escapeHtml(fieldIdFallback);
  });

  // Then, handle HTML mention spans - supports multiple formats:
  // 1. Original: <span data-beautiful-mention="true" data-value="FIELD_ID">content</span>
  // 2. Lexical: <span data-lexical-beautiful-mention="true" data-lexical-beautiful-mention-value="FIELD_ID">content</span>
  // 3. Lexical with data: <span data-lexical-beautiful-mention="true" ... data-lexical-beautiful-mention-data="{...}">content</span>

  // First try the standard format with data-value or data-lexical-beautiful-mention-value
  // Use length-limited patterns to prevent ReDoS while maintaining functionality
  // No `i` flag — HTML attribute values for booleans are case-sensitive
  const mentionRegex = /<span[^>]{0,500}data-(?:lexical-)?beautiful-mention="true"[^>]{0,500}data-(?:lexical-beautiful-mention-)?value="([^"]{1,200})"[^>]{0,200}>([^<]{0,5000})<\/span>/g;

  result = result.replace(mentionRegex, (match, fieldId, _originalContent) => {
    // Get the actual response value for this field ID
    const responseValue = responses[fieldId];

    if (responseValue !== undefined && responseValue !== null && responseValue !== '') {
      // Convert response value to string and escape HTML special characters
      const valueStr = mentionValueToString(responseValue, fieldsById.get(fieldId));
      return valueStr === '' ? fallbackFor(fieldId) : escapeHtml(valueStr);
    }

    // Fallback: try to show field label if available
    if (fieldLabels && fieldLabels[fieldId]) {
      const labelFallback = `[${fieldLabels[fieldId]}]`;
      return escapeHtml(labelFallback);
    }

    // Final fallback: show field ID in brackets
    const fieldIdFallback = `[${fieldId}]`;
    return escapeHtml(fieldIdFallback);
  });

  return result;
}

/**
 * Plain-text variant of {{field-id}} placeholder substitution.
 *
 * Unlike substituteMentions, output is NOT HTML-escaped — use this for
 * non-HTML targets such as PDF text elements, where escaped entities
 * (&amp; etc.) would render literally.
 *
 * @param text - Plain text containing {{field-id}} placeholders
 * @param responses - User responses as key-value pairs where key is field ID and value is the response
 * @param fieldLabels - Optional mapping of field IDs to human-readable labels for fallback display
 * @returns Text with placeholders replaced by actual values
 */
export function substitutePlaceholdersPlainText(
  text: string,
  responses: Record<string, any>,
  fieldLabels?: Record<string, string>
): string {
  if (!text) return text;

  // Use non-greedy quantifier with limit to prevent ReDoS (same pattern as substituteMentions)
  const placeholderRegex = /\{\{([^}]{1,500})\}\}/g;
  return text.replace(placeholderRegex, (_match, fieldId) => {
    const responseValue = responses[fieldId];

    if (responseValue !== undefined && responseValue !== null && responseValue !== '') {
      // An object answer is an address (one joined line); any other object has no plain-text form,
      // so it falls through to the label instead of printing "[object Object]".
      const text = Array.isArray(responseValue)
        ? responseValue.join(', ')
        : typeof responseValue === 'object'
          ? formatAddressValue(responseValue)
          : String(responseValue);
      if (text !== '') return text;
    }

    // Fallback: show field label if available, otherwise the field ID, in brackets
    if (fieldLabels && fieldLabels[fieldId]) {
      return `[${fieldLabels[fieldId]}]`;
    }
    return `[${fieldId}]`;
  });
}

/**
 * Extracts field IDs from mention HTML content
 *
 * @param html - HTML content containing mentions
 * @returns Array of unique field IDs found in the content
 */
export function extractMentionFieldIds(html: string): string[] {
  if (!html) return [];

  // Use length-limited patterns to prevent ReDoS while maintaining functionality
  const mentionRegex = /<span[^>]{0,500}data-(?:lexical-)?beautiful-mention="true"[^>]{0,500}data-(?:lexical-beautiful-mention-)?value="([^"]{1,200})"[^>]{0,200}>/g;
  const fieldIds: string[] = [];
  let match;

  while ((match = mentionRegex.exec(html)) !== null) {
    const fieldId = match[1];
    if (fieldId && !fieldIds.includes(fieldId)) {
      fieldIds.push(fieldId);
    }
  }

  return fieldIds;
}

/**
 * Escapes HTML special characters to prevent XSS attacks
 * 
 * @param text - Text to escape
 * @returns Escaped text safe for HTML insertion
 */
export function escapeHtml(text: string): string {
  if (!text) return text;

  const htmlEscapes: Record<string, string> = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  };

  return text.replace(/[&<>"']/g, (match) => htmlEscapes[match] || match);
}

/**
 * Creates a field labels mapping from form schema
 * Helper function to extract field IDs and labels from deserialized form schema
 * 
 * @param formSchema - Deserialized form schema object
 * @returns Mapping of field IDs to labels
 */
export function createFieldLabelsMap(formSchema: any): Record<string, string> {
  const fieldLabels: Record<string, string> = {};

  if (!formSchema?.pages) return fieldLabels;

  for (const page of formSchema.pages) {
    if (!page?.fields) continue;

    for (const field of page.fields) {
      if (field?.id && field?.label) {
        // Labels that quote another answer ({{fieldId}}) read "Thanks [Full name]!"
        fieldLabels[field.id] = resolveLabelForDisplay(field.label, formSchema);
      }
    }
  }

  return fieldLabels;
}