import * as Y from 'yjs';
import { linkTokensToKit, sameBrandTokens, sanitizeDesignTokens } from '@dculus/types';
import { prisma } from '../lib/prisma.js';
import { logger } from '../lib/logger.js';
import { kitTokensOf } from './brandKitService.js';

/**
 * Runs (debounced) after a builder edits a form's document:
 *  - keeps `Form.brandKitId` in step with `layout.tokens.kitId`, so a form the
 *    builder detached ("Customise this form") stops receiving kit updates;
 *  - when the organisation brand is locked and the editor is not an owner,
 *    puts the kit's tokens back if they were changed or the link was removed.
 */
export async function reconcileFormBrand(formId: string, document: Y.Doc, userId: string | undefined): Promise<void> {
  try {
    const layout = document.getMap('formSchema').get('layout');
    if (!(layout instanceof Y.Map)) return;
    const tokens = sanitizeDesignTokens(layout.get('tokens'));

    const form = await prisma.form.findUnique({
      where: { id: formId },
      select: {
        organizationId: true,
        brandKitId: true,
        organization: { select: { brandLocked: true } },
      },
    });
    if (!form) return;

    if (form.organization.brandLocked && userId) {
      const member = await prisma.member.findFirst({
        where: { organizationId: form.organizationId, userId },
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
          if (tokens?.kitId !== kit.id || !sameBrandTokens(tokens, expected)) {
            document.transact(() => layout.set('tokens', expected));
            logger.info(`[BrandKit] Brand lock restored kit ${kit.id} on form ${formId}`);
          }
          if (form.brandKitId !== kit.id) {
            await prisma.form.update({ where: { id: formId }, data: { brandKitId: kit.id } });
          }
          return;
        }
      }
    }

    // Mirror the document's link into the column
    let linkedKitId: string | null = tokens?.kitId ?? null;
    if (linkedKitId) {
      const kit = await prisma.organizationBrandKit.findUnique({
        where: { id: linkedKitId },
        select: { organizationId: true },
      });
      if (!kit || kit.organizationId !== form.organizationId) linkedKitId = null;
    }
    if (linkedKitId !== form.brandKitId) {
      await prisma.form.update({ where: { id: formId }, data: { brandKitId: linkedKitId } });
    }
  } catch (error) {
    logger.error(`[BrandKit] Failed to reconcile the brand of form ${formId}:`, error);
  }
}
