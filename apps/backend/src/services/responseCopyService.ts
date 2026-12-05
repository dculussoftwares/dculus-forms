import {
  deserializeFormSchema,
  extractEmailFields,
  FieldType,
  FillableFormField,
  FileUploadField,
  formatMatrixAnswer,
  formatAddressValue,
  formatRankingValue,
  formatStoredTime,
  formatYesNoValue,
  normalizeMatrixConfig,
  type FormSchema,
} from '@dculus/types';
import { createRecallAnswerSource, escapeHtml, resolveRecallText } from '@dculus/utils';
import { prisma } from '../lib/prisma.js';
import { logger } from '../lib/logger.js';
import { isSingleEmailAddress } from '../lib/emailAddress.js';
import { sendEmail } from './emailService.js';
import { getFormEmailBrand } from './formEmailBrand.js';
import { resolveResponsePdfAttachment } from './pdfTemplateService.js';
import { generateResponseCopyEmailHtml, type ResponseCopyQaRow } from '../templates/responseCopyEmail.js';
import { checkUsageExceeded } from '../subscriptions/usageService.js';
import { emitEmailSent } from '../subscriptions/events.js';

interface SendResponseCopyParams {
  form: {
    id: string;
    organizationId: string;
    title: string;
    formSchema: any;
    settings?: {
      responseCopy?: {
        enabled: boolean;
        mode: 'always' | 'respondentChoice';
        emailFieldId?: string;
        pdfTemplateId?: string;
        subject?: string;
      };
    } | null;
  };
  response: {
    id: string;
    data: Record<string, any>;
  };
  /** Whether the respondent checked "send me a copy" — irrelevant when mode is 'always'. */
  consent: boolean;
}

/**
 * Fire-and-forget: sends the respondent a copy of their own answers by email,
 * if the form owner has enabled it. Mirrors the recipient-resolution and
 * PDF-attachment behavior of the email plugin (plugins/email/handler.ts), but
 * lives outside the plugin system since this is a first-class form setting,
 * not an admin-managed integration. Never throws — the caller (submitResponse)
 * treats this as best-effort and must not fail the submission because of it.
 */
export async function sendResponseCopyIfEnabled({
  form,
  response,
  consent,
}: SendResponseCopyParams): Promise<void> {
  const settings = form.settings?.responseCopy;
  if (!settings?.enabled) return;
  // Default-deny: consent is required unless mode is explicitly 'always'. `mode` is a
  // plain string end to end (no GraphQL enum), so this must not treat an unexpected/
  // malformed value as implicit consent to send — only the literal 'always' skips it.
  if (settings.mode !== 'always' && !consent) return;
  if (!settings.emailFieldId || !form.formSchema) return;

  let schema: FormSchema;
  try {
    schema = deserializeFormSchema(form.formSchema);
  } catch (error: any) {
    logger.error('Response copy skipped: failed to deserialize form schema', {
      formId: form.id,
      error: error.message,
    });
    return;
  }

  // The configured field could have been deleted/renamed since the setting
  // was saved — treat that exactly like "not configured" rather than
  // guessing at a recipient.
  const isValidRecipientField = extractEmailFields(schema).some((f) => f.id === settings.emailFieldId);
  if (!isValidRecipientField) {
    logger.warn('Response copy skipped: configured email field no longer exists on the form', {
      formId: form.id,
      emailFieldId: settings.emailFieldId,
    });
    return;
  }

  const recipient = response.data?.[settings.emailFieldId];
  if (typeof recipient !== 'string' || !recipient.trim()) return;

  // The value is respondent-supplied: only a single plain address is allowed so
  // the copy can never be fanned out to several recipients or carry injected headers.
  if (!isSingleEmailAddress(recipient.trim())) {
    logger.warn('Response copy skipped: recipient is not a single valid email address', {
      formId: form.id,
      responseId: response.id,
    });
    return;
  }

  // Enforce the org's emails-sent usage limit before sending — mirrors the
  // hard-block enforcement used for views/submissions.
  const usageExceeded = await checkUsageExceeded(form.organizationId);
  if (usageExceeded.emailsExceeded) {
    logger.warn('Response copy skipped: organization has exceeded its email usage limit', {
      formId: form.id,
      organizationId: form.organizationId,
    });
    return;
  }

  // The copy goes to the respondent, who never saw the hidden fields
  const respondentData = withoutHiddenFieldValues(schema, response.data ?? {});
  let attachment: { filename: string; content: Buffer; contentType: string } | undefined;

  if (settings.pdfTemplateId) {
    const { attachment: pdfAttachment, error } = await resolveResponsePdfAttachment(prisma, {
      pdfTemplateId: settings.pdfTemplateId,
      formId: form.id,
      responseId: response.id,
      deserializedSchema: schema,
      responseData: respondentData,
      analyticsTrigger: 'respondent_copy',
    });

    if (pdfAttachment) {
      attachment = pdfAttachment;
    } else {
      // Fall back to the plain Q&A summary below rather than sending nothing.
      logger.warn('Response copy PDF attachment failed; falling back to a plain summary', {
        formId: form.id,
        responseId: response.id,
        error,
      });
    }
  }

  const qaRows = attachment ? [] : buildResponseSummaryRows(schema, respondentData);
  const subject = settings.subject?.trim() || `Your response to ${form.title}`;

  const brand = await getFormEmailBrand(form.id);
  const html = generateResponseCopyEmailHtml({
    formTitle: form.title,
    hasAttachment: Boolean(attachment),
    qaRows,
    brand,
  });

  await sendEmail({
    to: recipient.trim(),
    subject,
    html,
    attachments: attachment ? [attachment] : undefined,
    fromName: brand?.senderName,
    analytics: { kind: 'respondent_copy', organizationId: form.organizationId },
  });

  logger.info('Response copy email sent', { formId: form.id, responseId: response.id });
  emitEmailSent(form.organizationId, form.id, 'response_copy');
}

/** Formats a single field's answer for the plain-text/HTML Q&A summary fallback. */
function formatAnswerValue(field: FillableFormField, value: any): string {
  if (value === null || value === undefined || value === '') return '&mdash;';

  if (field instanceof FileUploadField) {
    const keys = Array.isArray(value) ? value : [value];
    const filenames = keys
      .filter((key): key is string => typeof key === 'string' && key.length > 0)
      .map((key) => key.split('/').pop() || key);
    return filenames.length ? escapeHtml(filenames.join(', ')) : '&mdash;';
  }

  // A signature is a stored image; the email names it rather than attaching private storage keys
  if (field.type === FieldType.SIGNATURE_FIELD) {
    return Array.isArray(value) && value.length > 0 ? 'Signed' : '&mdash;';
  }
  // Matrix: "Row: Column" pairs with the field's current labels
  if (field.type === FieldType.MATRIX_FIELD) {
    const text = formatMatrixAnswer(normalizeMatrixConfig(field as { rows?: unknown; columns?: unknown }), value);
    return text ? escapeHtml(text) : '&mdash;';
  }

  // A ranking keeps its order: "A > B > C"
  if (field.type === FieldType.RANKING_FIELD && Array.isArray(value)) {
    return value.length ? escapeHtml(formatRankingValue(value)) : '&mdash;';
  }

  if (Array.isArray(value)) {
    return value.length ? escapeHtml(value.map(String).join(', ')) : '&mdash;';
  }

  // An address is an object of parts: one line, in display order
  if (field.type === FieldType.ADDRESS_FIELD) {
    return escapeHtml(formatAddressValue(value)) || '&mdash;';
  }

  // Yes/No is stored as 'yes' | 'no'; the respondent sees the labels they answered with
  if (field.type === FieldType.YES_NO_FIELD) {
    return escapeHtml(formatYesNoValue(value, field as { yesLabel?: string; noLabel?: string }) || String(value));
  }
  if (field.type === FieldType.TIME_FIELD) {
    const timeFormat = (field as { timeFormat?: string }).timeFormat === '24h' ? '24h' : '12h';
    return escapeHtml(formatStoredTime(value, timeFormat, 'en-US'));
  }

  return escapeHtml(String(value));
}

/** The answers without hidden-field values, for anything the respondent receives. */
export function withoutHiddenFieldValues(
  schema: FormSchema,
  data: Record<string, unknown>
): Record<string, unknown> {
  const hiddenIds = new Set(
    schema.pages.flatMap((page) => page.fields.filter((f) => f.type === FieldType.HIDDEN_FIELD).map((f) => f.id))
  );
  if (hiddenIds.size === 0) return data;
  return Object.fromEntries(Object.entries(data).filter(([fieldId]) => !hiddenIds.has(fieldId)));
}

/**
 * Walks the schema in page/field order, pairing each fillable field with its formatted answer.
 * Hidden fields are left out: this copy goes to the respondent, who never saw them.
 */
export function buildResponseSummaryRows(
  schema: FormSchema,
  data: Record<string, any>
): ResponseCopyQaRow[] {
  const rows: ResponseCopyQaRow[] = [];
  // A question quoting an earlier answer reads as the respondent saw it: "Thanks Ada!"
  const recall = createRecallAnswerSource(schema, data);

  for (const page of schema.pages) {
    for (const field of page.fields) {
      if (!(field instanceof FillableFormField) || field.type === FieldType.HIDDEN_FIELD) continue;
      rows.push({
        label: escapeHtml(resolveRecallText(field.label || '', recall) || 'Untitled question'),
        answer: formatAnswerValue(field, data?.[field.id]),
      });
    }
  }

  return rows;
}
