import * as Y from 'yjs';
import { linkTokensToKit, sameBrandTokens, sanitizeDesignTokens, unlinkTokens } from '@dculus/types';
import { prisma } from '../lib/prisma.js';
import { logger } from '../lib/logger.js';
import { kitTokensOf } from './brandKitService.js';
import { withFormBrandLock } from './formBrandDocument.js';

/** The brand part of a form document, as a stable string (for change detection). */
export const brandSnapshotOf = (document: Y.Doc): string => {
  const layout = document.getMap('formSchema').get('layout');
  return JSON.stringify(layout instanceof Y.Map ? (sanitizeDesignTokens(layout.get('tokens')) ?? null) : null);
};

/**
 * Runs (debounced) after a builder changes a form's brand tokens.
 * `brandAuthorId` is the user whose edit changed the brand (not merely the
 * last editor), so an owner's unrelated edit cannot authorise someone else's
 * brand change.
 *
 *  - Keeps `Form.brandKitId` in step with `layout.tokens.kitId`, so a form the
 *    builder detached ("Customise this form") stops receiving kit updates, and
 *    drops a link to a deleted or foreign kit from the document as well.
 *  - When the organisation brand is locked and the author is not an owner,
 *    puts the kit's tokens back if they were changed or the link was removed.
 *
 * Runs under the form's brand lock and reads the document and the column
 * inside it, so it never acts on state older than a concurrent kit switch.
 * Returns true when it changed the document.
 */
export function reconcileFormBrand(formId: string, document: Y.Doc, brandAuthorId: string | undefined): Promise<boolean> {
  return withFormBrandLock(formId, async () => {
    try {
      if (document.isDestroyed) return false;
      const layout = document.getMap('formSchema').get('layout');
      if (!(layout instanceof Y.Map)) return false;
      const tokens = sanitizeDesignTokens(layout.get('tokens'));

      const form = await prisma.form.findUnique({
        where: { id: formId },
        select: {
          organizationId: true,
          brandKitId: true,
          organization: { select: { brandLocked: true } },
        },
      });
      if (!form) return false;

      if (form.organization.brandLocked && brandAuthorId) {
        const member = await prisma.member.findFirst({
          where: { organizationId: form.organizationId, userId: brandAuthorId },
          select: { role: true },
        });
        if (member?.role !== 'owner') {
          const kit =
            (form.brandKitId && (await prisma.organizationBrandKit.findUnique({ where: { id: form.brandKitId } }))) ||
            (await prisma.organizationBrandKit.findFirst({
              where: { organizationId: form.organizationId },
              orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
            }));
          if (kit) {
            const expected = linkTokensToKit(kitTokensOf(kit), kit.id);
            let restored = false;
            if (tokens?.kitId !== kit.id || !sameBrandTokens(tokens, expected)) {
              document.transact(() => layout.set('tokens', expected));
              restored = true;
              logger.info(`[BrandKit] Brand lock restored kit ${kit.id} on form ${formId}`);
            }
            if (form.brandKitId !== kit.id) {
              await prisma.form.update({ where: { id: formId }, data: { brandKitId: kit.id } });
            }
            return restored;
          }
        }
      }

      // Mirror the document's link into the column; a link to a missing or foreign kit is dropped
      let linkedKitId: string | null = tokens?.kitId ?? null;
      let changed = false;
      if (linkedKitId) {
        const kit = await prisma.organizationBrandKit.findUnique({
          where: { id: linkedKitId },
          select: { organizationId: true },
        });
        if (!kit || kit.organizationId !== form.organizationId) {
          linkedKitId = null;
          const standalone = unlinkTokens(tokens);
          document.transact(() => {
            if (standalone) layout.set('tokens', standalone);
            else layout.delete('tokens');
          });
          changed = true;
        }
      }
      if (linkedKitId !== form.brandKitId) {
        await prisma.form.update({ where: { id: formId }, data: { brandKitId: linkedKitId } });
      }
      return changed;
    } catch (error) {
      logger.error(`[BrandKit] Failed to reconcile the brand of form ${formId}:`, error);
      return false;
    }
  });
}
