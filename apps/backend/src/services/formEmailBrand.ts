import { sanitizeDesignTokens } from '@dculus/types';
import { prisma } from '../lib/prisma.js';
import { logger } from '../lib/logger.js';
import { constructCdnUrl } from '../utils/cdn.js';
import type { EmailBrand } from '../templates/emailLayout.js';

/**
 * The brand an email about a form carries: the kit the form follows, or the
 * form's own brand tokens. `null` when the form is unbranded, so those emails
 * keep the standard Dculus look.
 */
export async function getFormEmailBrand(formId: string): Promise<EmailBrand | null> {
  try {
    const form = await prisma.form.findUnique({
      where: { id: formId },
      select: {
        formSchema: true,
        organization: { select: { name: true } },
        brandKit: { select: { tokens: true, emailSenderName: true } },
      },
    });
    if (!form) return null;
    const tokens = sanitizeDesignTokens(
      form.brandKit?.tokens ?? (form.formSchema as { layout?: { tokens?: unknown } } | null)?.layout?.tokens
    );
    const senderName = form.brandKit?.emailSenderName ?? null;
    if (!tokens?.primaryColor && !tokens?.logoKey && !senderName) return null;
    return {
      name: senderName ?? form.organization.name,
      senderName,
      logoUrl: tokens?.logoKey ? constructCdnUrl(tokens.logoKey) : null,
      primaryColor: tokens?.primaryColor ?? null,
    };
  } catch (error) {
    logger.warn(`Could not load the email brand of form ${formId}`, error);
    return null;
  }
}
