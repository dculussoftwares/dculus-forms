// Leaf module (no imports) so schemas built at module load can use these without an import cycle.
// Holds the signature field's pure rules; the SignatureField class itself lives in index.ts.

/**
 * A signature is stored exactly like a one-file upload: while the respondent fills the form the
 * answer is a one-element File[] holding a PNG; on submit it is uploaded through the existing
 * FormResponse flow (private bucket) and the answer becomes a one-element string[] of storage keys.
 * Typed-name signatures are rasterized to the same PNG so every consumer sees a single shape.
 */
export const SIGNATURE_MIME_TYPE = 'image/png';
export const SIGNATURE_MAX_FILES = 1;
/** A drawn or typed signature PNG is a few KB; 1 MB leaves room for hi-dpi canvases. */
export const SIGNATURE_MAX_FILE_BYTES = 1024 * 1024;
export const SIGNATURE_MAX_FILE_SIZE_MB = 1;
export const SIGNATURE_TYPED_NAME_MAX_LENGTH = 80;
export const SIGNATURE_FILE_NAME = 'signature.png';

/** Whether a typed-name signature is offered next to drawing (default on: it is the accessible path). */
export const normalizeSignatureConfig = (
  input: { allowTyped?: unknown } | null | undefined
): { allowTyped: boolean } => ({
  allowTyped: input?.allowTyped !== false,
});

/** A stored signature answer: exactly one storage key, always a PNG (uploads are re-extensioned by detected type). */
export const isSignatureFileKey = (value: unknown): value is string =>
  typeof value === 'string' && value.length <= 512 && /\.png$/i.test(value);

export const isSignatureAnswerKeys = (value: unknown): value is string[] =>
  Array.isArray(value) && value.length === SIGNATURE_MAX_FILES && value.every(isSignatureFileKey);
