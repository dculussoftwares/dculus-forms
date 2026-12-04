import {
  FieldType,
  FILE_UPLOAD_MAX_FILE_SIZE_MB,
  FileUploadField,
  fileUploadLimits,
  SIGNATURE_MAX_FILE_SIZE_MB,
  SIGNATURE_MIME_TYPE,
  isFileTypeAllowed,
  type FormSchema,
} from '@dculus/types';
import { GRAPHQL_ERROR_CODES } from '@dculus/types/graphql.js';
import { BotChallengeError } from './turnstile';

// Respondent file uploads: the checks before submit and the upload itself.

const MAX_FILE_SIZE_BYTES = FILE_UPLOAD_MAX_FILE_SIZE_MB * 1024 * 1024; // matches the backend cap for respondent uploads

export function validateFiles(
  responses: Record<string, unknown>,
  formSchema: FormSchema
): string | null {
  // Build field-level limits from the schema
  const fieldLimits: Record<string, { maxMb: number; mimeTypes: string[] }> = {};
  for (const page of formSchema.pages) {
    for (const field of page.fields) {
      if (field.type === FieldType.FILE_UPLOAD_FIELD) {
        // The same limits the file picker applies, so a file it accepted is never refused here.
        const { maxMb, allowedMimeTypes } = fileUploadLimits(field as FileUploadField);
        fieldLimits[field.id] = { maxMb, mimeTypes: allowedMimeTypes };
      } else if (field.type === FieldType.SIGNATURE_FIELD) {
        // The drawn signature is always a small PNG
        fieldLimits[field.id] = { maxMb: SIGNATURE_MAX_FILE_SIZE_MB, mimeTypes: [SIGNATURE_MIME_TYPE] };
      }
    }
  }

  for (const [fieldId, value] of Object.entries(responses)) {
    if (!Array.isArray(value)) continue;
    const limits = fieldLimits[fieldId];
    const maxBytes = limits ? limits.maxMb * 1024 * 1024 : MAX_FILE_SIZE_BYTES;
    for (const file of value.filter((item): item is File => item instanceof File)) {
      if (file.size > maxBytes) {
        return `File "${file.name}" exceeds the maximum allowed size of ${limits?.maxMb ?? FILE_UPLOAD_MAX_FILE_SIZE_MB} MB.`;
      }
      if (limits?.mimeTypes.length && !isFileTypeAllowed(file.type, limits.mimeTypes)) {
        return `File "${file.name}" has an unsupported type. Allowed: ${limits.mimeTypes.join(', ')}.`;
      }
    }
  }
  return null;
}

/** Turns an upload rejection into a message a respondent can act on. */
export function describeUploadFailure(
  file: File,
  status: number,
  body: { error?: string; code?: string }
): string {
  const name = `"${file.name}"`;
  if (status === 413 || body.code === 'FILE_TOO_LARGE') {
    return `${name} is too large. Files can be at most ${FILE_UPLOAD_MAX_FILE_SIZE_MB} MB. Please choose a smaller file.`;
  }
  if (status === 429 || body.code === 'RATE_LIMITED') {
    return 'Too many uploads in a short time. Please wait a minute and try again.';
  }
  if (body.code === 'UPLOAD_BUSY' || status === 503) {
    return 'Uploads are busy right now. Please try again in a moment.';
  }
  if (status === 403) {
    return body.error ?? `${name} could not be uploaded because this form is not accepting submissions.`;
  }
  return body.error ?? `Could not upload ${name} (error ${status}). Please try again.`;
}

/**
 * Upload a single File to the backend REST endpoint and return its R2 storage key.
 */
export async function uploadFormResponseFile(
  file: File,
  formId: string,
  uploadUrl: string,
  botPass: string | null
): Promise<string> {
  const formData = new FormData();
  formData.append('file', file);
  formData.append('type', 'FormResponse');
  formData.append('formId', formId);

  // Query params let the backend authorize and size-check before buffering the file.
  const query = new URLSearchParams({ type: 'FormResponse', formId });
  // A query param (not a header) keeps the request free of a CORS preflight.
  if (botPass) query.set('botPass', botPass);
  let response: Response;
  try {
    // Cookies let the backend apply the form's sign-in / email-domain rules to the upload.
    response = await fetch(`${uploadUrl}?${query.toString()}`, {
      method: 'POST',
      body: formData,
      credentials: 'include',
    });
  } catch {
    throw new Error(
      `Could not upload "${file.name}". Please check your connection and try again.`
    );
  }

  if (!response.ok) {
    let body: { error?: string; code?: string } = {};
    try {
      body = await response.json();
    } catch {
      /* non-JSON body (for example a proxy rejecting an oversized request) */
    }
    if (body.code === GRAPHQL_ERROR_CODES.BOT_CHECK_REQUIRED) throw new BotChallengeError('required');
    throw new Error(describeUploadFailure(file, response.status, body));
  }

  const data = (await response.json()) as { key: string };
  return data.key;
}

/**
 * Uploads every File still in the answers (picked files normally upload when
 * picked; this catches one still on its way or one that failed) and swaps it
 * for its storage key.
 * A file field can mix new Files with keys already stored on a response
 * that is being edited; those keys pass through untouched.
 */
export async function uploadPendingFiles(
  responses: Record<string, unknown>,
  upload: (file: File) => Promise<string>
): Promise<Record<string, unknown>> {
  const processed: Record<string, unknown> = { ...responses };
  for (const [fieldId, value] of Object.entries(responses)) {
    if (!Array.isArray(value) || !value.some((item) => item instanceof File)) continue;
    processed[fieldId] = await Promise.all(value.map((item) => (item instanceof File ? upload(item) : item)));
  }
  return processed;
}

export function hasPendingFiles(responses: Record<string, unknown>): boolean {
  return Object.values(responses).some((value) => Array.isArray(value) && value.some((item) => item instanceof File));
}
