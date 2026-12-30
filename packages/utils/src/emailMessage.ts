/**
 * Plain text to the email HTML the automation editor and the email step use. Shared by the AI chat
 * server, which checks a proposed email, and the chat card, where the owner can edit it first.
 */

const escapeHtml = (value: string): string =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

/** A mention chip the automation editor renders and the email handler substitutes. */
const mentionSpan = (fieldId: string, label: string): string =>
  `<span data-lexical-beautiful-mention="true" data-lexical-beautiful-mention-trigger="@" data-lexical-beautiful-mention-value="${escapeHtml(fieldId)}" data-lexical-beautiful-mention-data='${escapeHtml(JSON.stringify({ label }))}'>@${escapeHtml(fieldId)}</span>`;

export type EmailMessageError =
  /** The email has no single response to take answers from (a scheduled summary). */
  | { error: 'noResponse' }
  | { error: 'unknownField'; reference: string };

/**
 * Paragraphs on blank lines, <br> on single newlines, and `{{Field label}}` to a mention chip.
 * Pass null as `resolveMention` when the email cannot quote answers.
 */
export function plainTextToEmailHtml(
  text: string,
  resolveMention: ((reference: string) => { id: string; label: string } | null) | null
): { html: string } | EmailMessageError {
  const chips: string[] = [];
  let failure: EmailMessageError | null = null;
  // \uE000 marks mention slots below, so strip any from the input first
  const withSlots = text.replace(/\uE000/g, '').replace(/\{\{([^}]{1,200})\}\}/g, (_match, reference: string) => {
    if (!resolveMention) {
      failure ??= { error: 'noResponse' };
      return '';
    }
    const field = resolveMention(reference.trim());
    if (!field) {
      failure ??= { error: 'unknownField', reference: reference.trim() };
      return '';
    }
    chips.push(mentionSpan(field.id, field.label));
    return `\uE000${chips.length - 1}\uE000`;
  });
  if (failure) return failure;

  const html = withSlots
    .replace(/\r\n/g, '\n')
    .split(/\n{2,}/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean)
    .map((paragraph) => `<p>${escapeHtml(paragraph).replace(/\n/g, '<br>')}</p>`)
    .join('')
    .replace(/\uE000(\d+)\uE000/g, (_match, index: string) => chips[Number(index)] ?? '');
  return { html: html || '<p></p>' };
}

/** Lower case, punctuation as spaces. Unicode-aware, so non-Latin labels (Tamil) stay distinct. */
export const normalizeUnicodeLabel = (value: string): string =>
  value.normalize('NFC').toLocaleLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();

/**
 * The one field an AI-written or typed reference means: its id, its label (ignoring case and
 * punctuation) or a unique partial match. Null rather than a guess when several fit.
 */
export function findFieldByReference<T extends { id: string; label?: string | null }>(fields: readonly T[], reference: string): T | null {
  const direct = fields.find((field) => field.id === reference);
  if (direct) return direct;
  const wanted = normalizeUnicodeLabel(reference);
  if (wanted === '') return null;
  const labelled = fields.map((field) => ({ field, label: normalizeUnicodeLabel(String(field.label ?? '')) }));
  const exact = labelled.filter(({ label }) => label === wanted);
  if (exact.length === 1) return exact[0].field;
  // An empty label (blank or symbols only) would be "included" in every reference
  const partial = labelled.filter(({ label }) => label !== '' && wanted.length >= 3 && (label.includes(wanted) || wanted.includes(label)));
  return partial.length === 1 ? partial[0].field : null;
}
