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

const connectionFailure = (file: File) =>
  new Error(`Could not upload "${file.name}". Please check your connection and try again.`);

type UploadResponseBody = { error?: string; code?: string; key?: string };

function parseUploadResponse(text: string): UploadResponseBody {
  try {
    const parsed: unknown = JSON.parse(text);
    return parsed && typeof parsed === 'object' ? (parsed as UploadResponseBody) : {};
  } catch {
    /* non-JSON body (for example a proxy rejecting an oversized request) */
    return {};
  }
}

/**
 * Upload a single File to the backend REST endpoint and return its R2 storage key.
 * Uses XMLHttpRequest rather than fetch so the bytes sent can be reported
 * through `onProgress` as a fraction (0–1); it is never called when the
 * browser cannot tell the request's size.
 */
export function uploadFormResponseFile(
  file: File,
  formId: string,
  uploadUrl: string,
  botPass: string | null,
  onProgress?: (fraction: number) => void
): Promise<string> {
  const formData = new FormData();
  formData.append('file', file);
  formData.append('type', 'FormResponse');
  formData.append('formId', formId);

  // Query params let the backend authorize and size-check before buffering the file.
  const query = new URLSearchParams({ type: 'FormResponse', formId });
  // A query param (not a header) keeps the request free of a CORS preflight.
  if (botPass) query.set('botPass', botPass);

  return new Promise<string>((resolve, reject) => {
    const fail = () => reject(connectionFailure(file));
    const xhr = new XMLHttpRequest();
    try {
      xhr.open('POST', `${uploadUrl}?${query.toString()}`);
    } catch {
      fail();
      return;
    }
    // Cookies let the backend apply the form's sign-in / email-domain rules to the upload.
    xhr.withCredentials = true;

    if (onProgress && xhr.upload) {
      xhr.upload.onprogress = (event) => {
        if (!event.lengthComputable || event.total <= 0) return;
        onProgress(Math.min(event.loaded / event.total, 1));
      };
    }

    xhr.onerror = fail;
    xhr.ontimeout = fail;
    xhr.onabort = fail;
    xhr.onload = () => {
      const { status } = xhr;
      const body = parseUploadResponse(xhr.responseText);
      if (status < 200 || status >= 300) {
        if (body.code === GRAPHQL_ERROR_CODES.BOT_CHECK_REQUIRED) {
          reject(new BotChallengeError('required'));
        } else {
          reject(new Error(describeUploadFailure(file, status, body)));
        }
        return;
      }
      if (typeof body.key !== 'string' || !body.key) {
        reject(new Error(`Could not upload "${file.name}". Please try again.`));
        return;
      }
      resolve(body.key);
    };

    try {
      xhr.send(formData);
    } catch {
      fail();
    }
  });
}

export type UploadProgressListener = (fraction: number) => void;

/**
 * One upload per File, shared by everyone who asks for it: the file field
 * starts it when the file is picked, and a submit before it finishes waits
 * for the same upload. Every caller's `onProgress` hears the shared upload's
 * progress; one that joins late hears the latest value straight away. A
 * failed upload is forgotten, so trying again starts a new one.
 */
/** Uploads still on their way: how many, and how far along together (null until any reports). */
export interface UploadActivity {
  count: number;
  /** 0–1, weighted by file size; null while no upload can tell its progress. */
  fraction: number | null;
}

export type SharedUploads = ((
  file: File,
  start: (onProgress: UploadProgressListener) => Promise<string>,
  options?: { onProgress?: UploadProgressListener }
) => Promise<string>) & {
  /** Hears every change to `getSnapshot()` (for useSyncExternalStore). */
  subscribe: (listener: () => void) => () => void;
  /** The uploads in progress now; the same object until it changes. */
  getSnapshot: () => UploadActivity;
};

const IDLE: UploadActivity = { count: 0, fraction: null };

/** What the submit overlay says while files are still uploading, e.g. "Waiting for 2 files to upload… 40%". */
export function describeUploadWait({ count, fraction }: UploadActivity): string {
  const files = count === 1 ? '1 file' : `${count} files`;
  const percent = fraction === null ? '' : ` ${Math.floor(Math.min(Math.max(fraction, 0), 1) * 100)}%`;
  return `Waiting for ${files} to upload…${percent}`;
}

export function createSharedUploads(): SharedUploads {
  type Upload = { promise: Promise<string>; listeners: Set<UploadProgressListener>; latest?: number };
  const uploads = new WeakMap<File, Upload>();
  // Strong references only while uploading, so the activity can be summed.
  const active = new Map<File, Upload>();
  const watchers = new Set<() => void>();
  let snapshot: UploadActivity = IDLE;

  const measure = (): UploadActivity => {
    if (active.size === 0) return IDLE;
    let total = 0;
    let sent = 0;
    let known = false;
    active.forEach((upload, file) => {
      const size = Math.max(file.size, 1);
      total += size;
      if (upload.latest !== undefined) {
        known = true;
        sent += size * upload.latest;
      }
    });
    return { count: active.size, fraction: known ? sent / total : null };
  };

  // Only a change in the count or in the whole percentage is news: progress
  // events come many times a second.
  const refresh = () => {
    const next = measure();
    const percent = (a: UploadActivity) => (a.fraction === null ? -1 : Math.floor(a.fraction * 100));
    if (next.count === snapshot.count && percent(next) === percent(snapshot)) return;
    snapshot = next;
    watchers.forEach((watcher) => watcher());
  };

  const begin = (file: File, start: (onProgress: UploadProgressListener) => Promise<string>): Upload => {
    const listeners = new Set<UploadProgressListener>();
    const upload: Upload = { promise: Promise.resolve(''), listeners };
    const report: UploadProgressListener = (fraction) => {
      upload.latest = fraction;
      listeners.forEach((listener) => listener(fraction));
      if (active.get(file) === upload) refresh();
    };
    try {
      upload.promise = start(report);
    } catch (error) {
      upload.promise = Promise.reject(error);
    }
    const settle = () => {
      listeners.clear();
      if (active.get(file) === upload) {
        active.delete(file);
        refresh();
      }
    };
    upload.promise.then(settle, () => {
      settle();
      if (uploads.get(file) === upload) uploads.delete(file);
    });
    uploads.set(file, upload);
    active.set(file, upload);
    refresh();
    return upload;
  };

  const share = ((file, start, options) => {
    // Only the first caller's `start` runs; later callers join its upload.
    const upload = uploads.get(file) ?? begin(file, start);
    const onProgress = options?.onProgress;
    if (onProgress) {
      upload.listeners.add(onProgress);
      if (upload.latest !== undefined) onProgress(upload.latest);
    }
    return upload.promise;
  }) as SharedUploads;
  share.subscribe = (watcher) => {
    watchers.add(watcher);
    return () => watchers.delete(watcher);
  };
  share.getSnapshot = () => snapshot;
  return share;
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
  upload: (file: File) => Promise<string>,
  /** The question a field asks, so a failure says which one to fix. */
  fieldLabel?: (fieldId: string) => string | undefined
): Promise<Record<string, unknown>> {
  const processed: Record<string, unknown> = { ...responses };
  for (const [fieldId, value] of Object.entries(responses)) {
    if (!Array.isArray(value) || !value.some((item) => item instanceof File)) continue;
    try {
      processed[fieldId] = await Promise.all(value.map((item) => (item instanceof File ? upload(item) : item)));
    } catch (error) {
      const label = fieldLabel?.(fieldId)?.trim();
      // A bot challenge is answered by the caller, not shown.
      if (!label || error instanceof BotChallengeError || !(error instanceof Error)) throw error;
      throw new Error(`“${label}”: ${error.message}`, { cause: error });
    }
  }
  return processed;
}

export function hasPendingFiles(responses: Record<string, unknown>): boolean {
  return Object.values(responses).some((value) => Array.isArray(value) && value.some((item) => item instanceof File));
}
