import * as Y from 'yjs';
import { sanitizeDesignTokens, type FormDesignTokens } from '@dculus/types';
import { prisma } from '../lib/prisma.js';
import { logger } from '../lib/logger.js';
import { collaborativeDocumentRepository } from '../repositories/index.js';
import { getHocuspocusServer } from './collaborationConnections.js';

/**
 * Server-side writes to a form's `layout.tokens`.
 *
 * The Y.js document is what the builder and the viewer read, so brand kit
 * changes are written there: through a Hocuspocus direct connection when the
 * server runs (open editors receive the change live, and the server persists it),
 * or straight into the stored document state otherwise (tests, scripts).
 * The `formSchema` column is a fallback copy and is patched as well.
 */

/** Returns the new tokens, `undefined` to remove them, or `false` to leave the form alone. */
export type TokensUpdater = (current: FormDesignTokens | undefined) => FormDesignTokens | undefined | false;

/**
 * - `changed`: the document now holds the new tokens.
 * - `unchanged`: the document already held them.
 * - `skipped`: the updater returned `false`.
 * - `missing`: the form has no document (or no layout) to write to.
 * - `failed`: the write threw; nothing can be assumed about the document.
 */
export type TokensWriteResult = 'changed' | 'unchanged' | 'skipped' | 'missing' | 'failed';

/** The document follows the requested tokens (written now or already). */
export const isApplied = (result: TokensWriteResult) => result === 'changed' || result === 'unchanged';

const applyToDoc = (doc: Y.Doc, update: TokensUpdater): { result: TokensWriteResult; next?: FormDesignTokens } => {
  const formSchemaMap = doc.getMap('formSchema');
  const layout = formSchemaMap.get('layout');
  if (!(layout instanceof Y.Map)) return { result: 'missing' };
  const current = sanitizeDesignTokens(layout.get('tokens'));
  const requested = update(current);
  if (requested === false) return { result: 'skipped' };
  const next = sanitizeDesignTokens(requested);
  if (JSON.stringify(next ?? null) === JSON.stringify(current ?? null)) return { result: 'unchanged', next };
  if (next) layout.set('tokens', next);
  else layout.delete('tokens');
  return { result: 'changed', next };
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

const patchSchemaColumn = async (formId: string, next: FormDesignTokens | undefined) => {
  const form = await prisma.form.findUnique({ where: { id: formId }, select: { formSchema: true } });
  const schema = form?.formSchema;
  if (!isRecord(schema) || !isRecord(schema.layout)) return;
  const layout: Record<string, unknown> = { ...schema.layout };
  if (JSON.stringify(layout.tokens ?? null) === JSON.stringify(next ?? null)) return;
  if (next) layout.tokens = next;
  else delete layout.tokens;
  await prisma.form.update({ where: { id: formId }, data: { formSchema: { ...schema, layout } as object } });
};

/**
 * Rewrites one form's tokens. Never throws: the outcome says whether the
 * document now follows the request, so callers only record a link that holds.
 * Callers that also write `Form.brandKitId` run inside `withFormBrandLock`.
 */
export async function updateFormTokens(formId: string, update: TokensUpdater): Promise<TokensWriteResult> {
  try {
    let outcome: { result: TokensWriteResult; next?: FormDesignTokens } = { result: 'missing' };
    const server = getHocuspocusServer();
    if (server) {
      const connection = await server.openDirectConnection(formId, { brandKitSync: true });
      try {
        await connection.transact((doc) => {
          outcome = applyToDoc(doc, update);
        });
      } finally {
        await connection.disconnect();
      }
    } else {
      const stored = await collaborativeDocumentRepository.fetchDocumentWithState(formId);
      if (stored?.state) {
        const doc = new Y.Doc();
        try {
          Y.applyUpdate(doc, new Uint8Array(stored.state));
          outcome = applyToDoc(doc, update);
          if (outcome.result === 'changed') {
            await collaborativeDocumentRepository.saveDocumentState(
              formId,
              Buffer.from(Y.encodeStateAsUpdate(doc)),
              (name) => `collab-${name}`
            );
          }
        } finally {
          doc.destroy();
        }
      }
    }
    // Also when unchanged: a retry repairs a fallback copy a failed earlier patch left behind
    if (isApplied(outcome.result)) await patchSchemaColumn(formId, outcome.next);
    return outcome.result;
  } catch (error) {
    logger.error(`[BrandKit] Failed to update tokens for form ${formId}:`, error);
    return 'failed';
  }
}

const formBrandQueues = new Map<string, Promise<unknown>>();

/**
 * Runs brand writes of one form one at a time (document + `brandKitId`
 * column), so two kit switches or a switch and a lock restore cannot
 * interleave and leave the document and the column on different kits.
 * In-process: the collaboration server for a form runs in one process.
 */
export function withFormBrandLock<T>(formId: string, task: () => Promise<T>): Promise<T> {
  const previous = formBrandQueues.get(formId) ?? Promise.resolve();
  const run = previous.then(task, task);
  const settled = run.catch(() => undefined);
  formBrandQueues.set(formId, settled);
  void settled.then(() => {
    if (formBrandQueues.get(formId) === settled) formBrandQueues.delete(formId);
  });
  return run;
}

/**
 * Runs `task` over `items` with at most `limit` in flight. When a task fails,
 * the tasks already started still finish before the first error is thrown,
 * so a caller never retries while an earlier attempt is still writing.
 */
export async function mapWithConcurrency<T, R>(items: T[], limit: number, task: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  let failure: { error: unknown } | null = null;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length && !failure) {
      const index = next++;
      try {
        results[index] = await task(items[index]);
      } catch (error) {
        failure ??= { error };
      }
    }
  });
  await Promise.all(workers);
  if (failure) throw (failure as { error: unknown }).error;
  return results;
}
