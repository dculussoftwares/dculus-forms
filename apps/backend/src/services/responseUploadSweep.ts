import { prisma } from '../lib/prisma.js';
import { logger } from '../lib/logger.js';
import { deleteFile } from './fileUploadService.js';
import { DRAFT_TTL_DAYS } from './responseDraftService.js';

/**
 * Respondent files upload as soon as they are picked, so some never end up in a
 * response: the form was abandoned, or the file was removed or replaced. Each
 * upload is recorded in `pending_response_upload`; this sweep deletes the
 * object once the record is older than any draft can live, unless a response,
 * a draft or an edit history entry still mentions the key.
 *
 * The mention check, not a "claimed on submit" flag, is what keeps a file:
 * every path that stores answers (submit, respondent edit, owner edit, draft)
 * is covered without each one having to report back.
 */

/** A day past the draft lifetime, so a file in a live draft is never collected. */
export const PENDING_UPLOAD_MAX_AGE_DAYS = DRAFT_TTL_DAYS + 1;
const BATCH_SIZE = 200;
const DAY_MS = 24 * 60 * 60 * 1000;

/** The upload route's `form_file` row (original name, size and type) for a respondent file. */
export interface ResponseFileRecord {
  id: string;
  key: string;
  type: string;
  formId: string;
  originalName: string;
  url: string;
  size: number;
  mimeType: string;
}

/**
 * Records a respondent upload: first the sweep record, so every stored object
 * can be collected if it is never used, then its `form_file` row. If the sweep
 * record cannot be stored, the object is deleted and the error rethrown (the
 * respondent sees a failed upload and tries again). If only the `form_file` row
 * fails, the sweep record is already there, so the object is still collected.
 * No transaction: under load, waiting for one made uploads fail for nothing.
 */
export async function recordResponseUpload(file: ResponseFileRecord): Promise<void> {
  try {
    await prisma.pendingResponseUpload.create({ data: { key: file.key, formId: file.formId } });
  } catch (error) {
    await deleteFile(file.key).catch((deleteError: unknown) => {
      logger.error(`Could not delete unrecorded response upload ${file.key}:`, deleteError);
    });
    throw error;
  }
  await prisma.formFile.create({ data: file });
}

/** Whether any stored answer (response, draft or edit history of the form) mentions the key. */
async function isKeyReferenced(key: string, formId: string): Promise<boolean> {
  // Keys are generated as files/form-response/{formId}/{ts}-{uuid}-{[a-z0-9-_]}{.ext},
  // so they appear verbatim in the JSON text; strpos avoids LIKE wildcards.
  const rows = await prisma.$queryRaw<Array<{ found: boolean }>>`
    SELECT (
      EXISTS (SELECT 1 FROM "response" r
              WHERE r."formId" = ${formId} AND strpos(r."data"::text, ${key}) > 0)
      OR EXISTS (SELECT 1 FROM "response_draft" d
                 WHERE d."formId" = ${formId} AND strpos(d."data"::text, ${key}) > 0)
      OR EXISTS (SELECT 1 FROM "response_field_change" c
                 JOIN "response_edit_history" h ON h."id" = c."editHistoryId"
                 JOIN "response" r ON r."id" = h."responseId"
                 WHERE r."formId" = ${formId}
                   AND (strpos(COALESCE(c."previousValue"::text, ''), ${key}) > 0
                        OR strpos(COALESCE(c."newValue"::text, ''), ${key}) > 0))
    ) AS "found"
  `;
  return rows[0]?.found === true;
}

export interface SweepResult {
  checked: number;
  kept: number;
  deleted: number;
  failed: number;
}

/**
 * One pass over the records old enough to collect. Records of used files are
 * dropped; unused files are deleted, then their record. A failed delete keeps
 * the record, so the next pass tries again.
 */
export async function sweepUnusedResponseUploads(now: Date = new Date()): Promise<SweepResult> {
  const cutoff = new Date(now.getTime() - PENDING_UPLOAD_MAX_AGE_DAYS * DAY_MS);
  const result: SweepResult = { checked: 0, kept: 0, deleted: 0, failed: 0 };
  let cursor: string | undefined;

  for (;;) {
    const batch = await prisma.pendingResponseUpload.findMany({
      where: { createdAt: { lt: cutoff }, ...(cursor ? { key: { gt: cursor } } : {}) },
      orderBy: { key: 'asc' },
      take: BATCH_SIZE,
    });
    if (batch.length === 0) break;
    cursor = batch[batch.length - 1].key;

    for (const { key, formId } of batch) {
      result.checked += 1;
      try {
        if (await isKeyReferenced(key, formId)) {
          result.kept += 1;
        } else if (await deleteFile(key)) {
          // The upload route's form_file record (name, size, type) goes with the object.
          await prisma.formFile.deleteMany({ where: { key } });
          result.deleted += 1;
        } else {
          result.failed += 1;
          continue;
        }
        await prisma.pendingResponseUpload.delete({ where: { key } });
      } catch (error) {
        result.failed += 1;
        logger.warn(`Response upload sweep failed for ${key}:`, error);
      }
    }
    if (batch.length < BATCH_SIZE) break;
  }

  if (result.checked > 0) {
    logger.info(
      `Response upload sweep: checked ${result.checked}, kept ${result.kept}, deleted ${result.deleted}, failed ${result.failed}`
    );
  }
  return result;
}
