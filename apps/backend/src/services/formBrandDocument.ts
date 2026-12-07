import * as Y from 'yjs';
import { sanitizeDesignTokens, type FormDesignTokens } from '@dculus/types';
import { prisma } from '../lib/prisma.js';
import { logger } from '../lib/logger.js';
import { collaborativeDocumentRepository } from '../repositories/index.js';
import { getHocuspocusServer } from './collaborationConnections.js';
import { isClusterMode } from '../lib/cluster.js';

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

type SchemaTokensPatch = (tokens: unknown) => FormDesignTokens | undefined | false;

/**
 * Rewrites `layout.tokens` of the `formSchema` fallback column. Guarded by the
 * row's `updatedAt` (compare-and-set, retried), so a concurrent write to the
 * schema is never overwritten with a copy read before it.
 */
const patchSchemaTokens = async (formId: string, patch: SchemaTokensPatch): Promise<void> => {
  for (let attempt = 0; attempt < 3; attempt++) {
    const form = await prisma.form.findUnique({ where: { id: formId }, select: { formSchema: true, updatedAt: true } });
    const schema = form?.formSchema;
    if (!form || !isRecord(schema) || !isRecord(schema.layout)) return;
    const next = patch(schema.layout.tokens);
    if (next === false) return;
    if (JSON.stringify(schema.layout.tokens ?? null) === JSON.stringify(next ?? null)) return;
    const layout: Record<string, unknown> = { ...schema.layout };
    if (next) layout.tokens = next;
    else delete layout.tokens;
    const { count } = await prisma.form.updateMany({
      where: { id: formId, updatedAt: form.updatedAt },
      data: { formSchema: { ...schema, layout } as object },
    });
    if (count === 1) return;
  }
  throw new Error(`formSchema of ${formId} kept changing; tokens not patched`);
};

const patchSchemaColumn = (formId: string, next: FormDesignTokens | undefined) =>
  patchSchemaTokens(formId, () => next);

/**
 * Drops a link to `kitId` from the `formSchema` fallback (keeping the look).
 * Repairs a form whose document was detached by an earlier attempt that then
 * failed to patch the fallback.
 */
export const unlinkSchemaColumn = (formId: string, kitId: string): Promise<void> =>
  patchSchemaTokens(formId, (tokens) => {
    const current = sanitizeDesignTokens(tokens);
    if (current?.kitId !== kitId) return false;
    const rest: FormDesignTokens = { ...current };
    delete rest.kitId;
    return Object.keys(rest).some((key) => key !== 'version') ? rest : undefined;
  });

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
    } else if (isClusterMode()) {
      // No collaboration server in this process (script/CLI) while replicas share Redis: the
      // document may be open on another replica, and writing the stored row would overwrite it.
      // Go through a running backend (openDirectConnection syncs via Redis) instead.
      logger.error(`[BrandKit] Not patching ${formId}: no collaboration server in this process while REDIS_URL is set`);
      return 'failed';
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

/** How long a brand write may hold a form's lock (the Y.js write plus two row updates). */
const FORM_BRAND_LOCK_TIMEOUT_MS = 30_000;

/**
 * Holds a Postgres advisory lock on the form for the task, so brand writes
 * coordinate across backend replicas too. The task's own queries use the
 * regular client; only the lock lives in this transaction.
 */
const withAdvisoryLock = <T>(formId: string, task: () => Promise<T>): Promise<T> =>
  prisma.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`form-brand:${formId}`}))`;
      return task();
    },
    { maxWait: 10_000, timeout: FORM_BRAND_LOCK_TIMEOUT_MS }
  );

/**
 * Runs brand writes of one form one at a time (document + `brandKitId`
 * column), so two kit switches, or a switch and a lock restore, cannot
 * interleave and leave the document and the column on different kits.
 * Queued in-process first (so waiting does not hold a database connection),
 * then under a per-form advisory lock shared by every replica.
 */
export function withFormBrandLock<T>(formId: string, task: () => Promise<T>): Promise<T> {
  const locked = () => withAdvisoryLock(formId, task);
  const previous = formBrandQueues.get(formId) ?? Promise.resolve();
  const run = previous.then(locked, locked);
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
