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

const applyToDoc = (doc: Y.Doc, update: TokensUpdater): { changed: boolean; next?: FormDesignTokens } => {
  const formSchemaMap = doc.getMap('formSchema');
  const layout = formSchemaMap.get('layout');
  if (!(layout instanceof Y.Map)) return { changed: false };
  const current = sanitizeDesignTokens(layout.get('tokens'));
  const result = update(current);
  if (result === false) return { changed: false };
  const next = sanitizeDesignTokens(result);
  if (JSON.stringify(next ?? null) === JSON.stringify(current ?? null)) return { changed: false, next };
  if (next) layout.set('tokens', next);
  else layout.delete('tokens');
  return { changed: true, next };
};

const patchSchemaColumn = async (formId: string, next: FormDesignTokens | undefined) => {
  const form = await prisma.form.findUnique({ where: { id: formId }, select: { formSchema: true } });
  const schema = form?.formSchema as Record<string, any> | null;
  if (!schema || typeof schema !== 'object' || !schema.layout) return;
  const layout = { ...schema.layout };
  if (next) layout.tokens = next;
  else delete layout.tokens;
  await prisma.form.update({ where: { id: formId }, data: { formSchema: { ...schema, layout } } });
};

/**
 * Rewrites one form's tokens. Never throws: a form whose document cannot be
 * updated is logged and reported as unchanged, so one broken form cannot stop
 * a kit update from reaching the others.
 */
export async function updateFormTokens(formId: string, update: TokensUpdater): Promise<boolean> {
  try {
    let outcome: { changed: boolean; next?: FormDesignTokens } = { changed: false };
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
          if (outcome.changed) {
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
    if (outcome.changed) await patchSchemaColumn(formId, outcome.next);
    return outcome.changed;
  } catch (error) {
    logger.error(`[BrandKit] Failed to update tokens for form ${formId}:`, error);
    return false;
  }
}

/** Runs `task` over `items` with at most `limit` in flight. */
export async function mapWithConcurrency<T, R>(items: T[], limit: number, task: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await task(items[index]);
    }
  });
  await Promise.all(workers);
  return results;
}
