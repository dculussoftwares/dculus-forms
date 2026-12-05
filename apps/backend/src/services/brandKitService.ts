import type { Prisma } from '#prisma-client';
import {
  BRAND_KIT_NAME_MAX,
  BRAND_KIT_SENDER_NAME_MAX,
  BRAND_KIT_THANK_YOU_MAX,
  DEFAULT_THANK_YOU_CONTENT,
  MAX_BRAND_KITS_PER_ORG,
  linkTokensToKit,
  sanitizeDesignTokens,
  unlinkTokens,
  type FormDesignTokens,
} from '@dculus/types';
import { GRAPHQL_ERROR_CODES } from '@dculus/types/graphql.js';
import { createGraphQLError } from '#graphql-errors';
import { brandKitRepository } from '../repositories/index.js';
import { logger } from '../lib/logger.js';
import {
  isApplied,
  mapWithConcurrency,
  updateFormTokens,
  withFormBrandLock,
  type TokensUpdater,
  type TokensWriteResult,
} from './formBrandDocument.js';

/**
 * Organisation brand kits (all free, in every edition).
 *
 * A form follows a kit when `layout.tokens.kitId` names it; `Form.brandKitId`
 * mirrors that link so the forms to update can be found without opening every
 * document. Saving a kit rewrites the tokens of each linked form (see
 * formBrandDocument.ts), so renderers never resolve the link themselves.
 */

type KitRecord = NonNullable<Awaited<ReturnType<typeof brandKitRepository.findById>>>;

export interface BrandKitInput {
  name?: string | null;
  tokens?: unknown;
  thankYouContent?: string | null;
  emailSenderName?: string | null;
  sourceUrl?: string | null;
}

/** Forms updated at once when a kit changes. */
const SYNC_CONCURRENCY = 4;

const badInput = (message: string) => createGraphQLError(message, GRAPHQL_ERROR_CODES.BAD_USER_INPUT);
const notFound = () => createGraphQLError('Brand kit not found', GRAPHQL_ERROR_CODES.NOT_FOUND);

export const assertOwner = (role: string | null | undefined): void => {
  if (role !== 'owner') {
    throw createGraphQLError(
      'Access denied: only the organization owner can manage brand kits',
      GRAPHQL_ERROR_CODES.NO_ACCESS
    );
  }
};

/** Kit tokens as stored: sanitized, never carrying a `kitId`. */
export const kitTokensOf = (kit: { tokens: unknown } | null | undefined): FormDesignTokens | undefined =>
  unlinkTokens(sanitizeDesignTokens(kit?.tokens));

const cleanText = (value: string | null | undefined, max: number): string | null => {
  if (value === undefined || value === null) return null;
  // Plain text only: drop control characters and anything that could break a mail header
  // eslint-disable-next-line no-control-regex -- control characters are stripped on purpose
  const text = value.replace(/[\u0000-\u001f\u007f<>"]/g, '').trim();
  return text ? text.slice(0, max) : null;
};

const cleanSourceUrl = (value: string | null | undefined): string | null => {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.toString().slice(0, 500) : null;
  } catch {
    return null;
  }
};

/** Validates client input into repository data. Only keys present in `input` are returned. */
const toWriteData = (input: BrandKitInput) => {
  const data: {
    name?: string;
    tokens?: Prisma.InputJsonValue;
    thankYouContent?: string | null;
    emailSenderName?: string | null;
    sourceUrl?: string | null;
  } = {};
  if (input.name !== undefined) {
    const name = cleanText(input.name, BRAND_KIT_NAME_MAX);
    if (!name) throw badInput('Brand kit name is required');
    data.name = name;
  }
  if (input.tokens !== undefined) {
    data.tokens = (unlinkTokens(sanitizeDesignTokens(input.tokens)) ?? { version: 1 }) as unknown as Prisma.InputJsonValue;
  }
  if (input.thankYouContent !== undefined) {
    const html = input.thankYouContent?.trim() ?? '';
    if (html.length > BRAND_KIT_THANK_YOU_MAX) throw badInput('Thank-you message is too long');
    data.thankYouContent = html || null;
  }
  if (input.emailSenderName !== undefined) {
    data.emailSenderName = cleanText(input.emailSenderName, BRAND_KIT_SENDER_NAME_MAX);
  }
  if (input.sourceUrl !== undefined) data.sourceUrl = cleanSourceUrl(input.sourceUrl);
  return data;
};

export const listBrandKits = async (organizationId: string) => {
  const [kits, counts] = await Promise.all([
    brandKitRepository.listByOrganization(organizationId),
    brandKitRepository.countLinkedForms(organizationId),
  ]);
  return kits.map((kit) => ({ ...kit, linkedFormCount: counts.get(kit.id) ?? 0 }));
};

export const getDefaultBrandKit = (organizationId: string) => brandKitRepository.findDefault(organizationId);

export const getBrandKitById = async (id: string): Promise<KitRecord> => {
  const kit = await brandKitRepository.findById(id);
  if (!kit) throw notFound();
  return kit;
};

export const isBrandLocked = (organizationId: string) => brandKitRepository.isOrganizationLocked(organizationId);

export const createBrandKit = async (
  organizationId: string,
  userId: string,
  memberRole: string | null | undefined,
  input: BrandKitInput & { makeDefault?: boolean | null }
) => {
  assertOwner(memberRole);
  const data = toWriteData({ name: input.name ?? 'Brand kit', ...input });
  const kit = await brandKitRepository.createWithinLimit(organizationId, data, userId, {
    makeDefault: Boolean(input.makeDefault),
    max: MAX_BRAND_KITS_PER_ORG,
  });
  if (!kit) throw badInput(`An organization can have at most ${MAX_BRAND_KITS_PER_ORG} brand kits`);
  return kit;
};

/**
 * Writes a form's tokens and then its `brandKitId` column, one form at a time.
 * `kitIdFor` picks the column value from the write's outcome (`undefined`
 * leaves the column alone), so a link is only recorded when the document
 * really follows it.
 */
const writeFormBrand = (
  formId: string,
  update: TokensUpdater,
  kitIdFor: (result: TokensWriteResult) => string | null | undefined
): Promise<TokensWriteResult> =>
  withFormBrandLock(formId, async () => {
    const result = await updateFormTokens(formId, update);
    const kitId = kitIdFor(result);
    if (kitId !== undefined) await brandKitRepository.setFormKit(formId, kitId);
    return result;
  });

const linkFailed = () =>
  createGraphQLError(
    "The form's design could not be updated. Try again in a moment.",
    GRAPHQL_ERROR_CODES.INTERNAL_SERVER_ERROR
  );

/** Pushes the kit's tokens into every form that follows it. Returns how many forms changed. */
export const syncBrandKitToForms = async (kit: KitRecord): Promise<number> => {
  const formIds = await brandKitRepository.listLinkedFormIds(kit.id);
  const linked = linkTokensToKit(kitTokensOf(kit), kit.id);
  const results = await mapWithConcurrency(formIds, SYNC_CONCURRENCY, (formId) => {
    let detached = false;
    return writeFormBrand(
      formId,
      (current) => {
        // The form was customised in the builder since it was linked: it is a copy now
        if (current?.kitId !== kit.id) {
          detached = true;
          return false;
        }
        return linked;
      },
      () => (detached ? null : undefined)
    );
  });
  return results.filter((result) => result === 'changed').length;
};

export const updateBrandKit = async (
  kit: KitRecord,
  userId: string,
  memberRole: string | null | undefined,
  input: BrandKitInput
) => {
  assertOwner(memberRole);
  const data = toWriteData(input);
  const updated = await brandKitRepository.update(kit.id, data, userId);
  if (data.tokens !== undefined) {
    const changed = await syncBrandKitToForms(updated);
    logger.info(`[BrandKit] Kit ${kit.id} saved; ${changed} linked form(s) updated`);
  }
  return updated;
};

export const setDefaultBrandKit = async (kit: KitRecord, memberRole: string | null | undefined) => {
  assertOwner(memberRole);
  await brandKitRepository.setDefault(kit.organizationId, kit.id);
  return { ...kit, isDefault: true };
};

/**
 * Deletes a kit. Forms that followed it keep its look as their own copy.
 * The oldest remaining kit becomes the default when the default is deleted.
 */
export const deleteBrandKit = async (kit: KitRecord, memberRole: string | null | undefined): Promise<boolean> => {
  assertOwner(memberRole);
  const formIds = await brandKitRepository.listLinkedFormIds(kit.id);
  const results = await mapWithConcurrency(formIds, SYNC_CONCURRENCY, (formId) =>
    writeFormBrand(
      formId,
      (current) => (current?.kitId === kit.id ? unlinkTokens(current) : false),
      (result) => (result === 'failed' ? undefined : null)
    )
  );
  // Keep the kit (and the links) while a form still names it, so deleting again can finish the job
  if (results.includes('failed')) throw linkFailed();
  const remaining = await brandKitRepository.deleteAndKeepDefault(kit.organizationId, kit.id);
  // A locked brand with no kit left would have nothing to enforce: unlock it
  if (remaining === 0 && (await brandKitRepository.isOrganizationLocked(kit.organizationId))) {
    await brandKitRepository.setOrganizationLocked(kit.organizationId, false);
  }
  return true;
};

/** Links one form to a kit (its tokens become the kit's), or unlinks it (`kitId` null) keeping a copy. */
export const setFormBrandKit = async (params: {
  formId: string;
  formOrganizationId: string;
  kitId: string | null;
  memberRole: string | null | undefined;
}) => {
  const { formId, formOrganizationId, kitId, memberRole } = params;
  if (memberRole !== 'owner' && (await brandKitRepository.isOrganizationLocked(formOrganizationId))) {
    // Locked brand: a non-owner may only bring an unlinked form back to the default kit
    const currentKitId = await brandKitRepository.getFormKitId(formId);
    const defaultKit = await brandKitRepository.findDefault(formOrganizationId);
    const allowed = kitId !== null && kitId === (currentKitId ?? defaultKit?.id);
    if (!allowed) {
      throw createGraphQLError(
        "The organization brand is locked: only the owner can change a form's brand kit",
        GRAPHQL_ERROR_CODES.NO_ACCESS
      );
    }
  }
  if (!kitId) {
    const result = await writeFormBrand(formId, (current) => unlinkTokens(current), (r) =>
      r === 'failed' ? undefined : null
    );
    if (result === 'failed') throw linkFailed();
    return null;
  }
  const kit = await getBrandKitById(kitId);
  if (kit.organizationId !== formOrganizationId) throw notFound();
  const result = await writeFormBrand(formId, () => linkTokensToKit(kitTokensOf(kit), kit.id), (r) =>
    isApplied(r) ? kit.id : undefined
  );
  if (!isApplied(result)) throw linkFailed();
  return kit;
};

/** Links many forms of the kit's organisation to it. Returns how many forms are now linked. */
export const applyBrandKitToForms = async (
  kit: KitRecord,
  memberRole: string | null | undefined,
  formIds: string[]
): Promise<number> => {
  assertOwner(memberRole);
  const orgForms = await brandKitRepository.listOrganizationForms(kit.organizationId);
  const allowed = new Set(orgForms.map((f) => f.id));
  const targets = [...new Set(formIds)].filter((id) => allowed.has(id));
  const linked = linkTokensToKit(kitTokensOf(kit), kit.id);
  const results = await mapWithConcurrency(targets, SYNC_CONCURRENCY, (formId) =>
    writeFormBrand(formId, () => linked, (result) => (isApplied(result) ? kit.id : undefined))
  );
  return results.filter(isApplied).length;
};

export const listBrandKitForms = (organizationId: string) => brandKitRepository.listOrganizationForms(organizationId);

/**
 * Turns the brand lock on or off. Turning it on can also link every form that
 * does not follow a kit yet to the default kit.
 */
export const setBrandLock = async (
  organizationId: string,
  memberRole: string | null | undefined,
  locked: boolean,
  applyDefaultToUnlinked: boolean
): Promise<boolean> => {
  assertOwner(memberRole);
  if (locked) {
    const kit = await brandKitRepository.findDefault(organizationId);
    if (!kit) throw badInput('Create a brand kit before locking the brand');
    if (applyDefaultToUnlinked) {
      const forms = await brandKitRepository.listOrganizationForms(organizationId);
      await applyBrandKitToForms(kit, memberRole, forms.filter((f) => !f.brandKitId).map((f) => f.id));
    }
  }
  await brandKitRepository.setOrganizationLocked(organizationId, locked);
  return locked;
};

/**
 * Brand for a form being created. Keeps a valid link from the schema (wizard,
 * duplicate), links the default kit when asked to or when the brand is locked,
 * and otherwise drops a stale or foreign `kitId`. Mutates and returns `schema`.
 */
export const applyBrandToNewFormSchema = async (
  organizationId: string,
  schema: any,
  options: { useDefaultKit?: boolean } = {}
): Promise<{ schema: any; brandKitId: string | null }> => {
  if (!schema || typeof schema !== 'object' || !schema.layout) return { schema, brandKitId: null };
  const layout = schema.layout;
  const tokens = sanitizeDesignTokens(layout.tokens);

  let kit: KitRecord | null = null;
  if (tokens?.kitId) {
    const candidate = await brandKitRepository.findById(tokens.kitId);
    if (candidate && candidate.organizationId === organizationId) kit = candidate;
  }
  const locked = await brandKitRepository.isOrganizationLocked(organizationId);
  if (!kit && (options.useDefaultKit || locked)) {
    kit = await brandKitRepository.findDefault(organizationId);
  }

  if (kit) {
    layout.tokens = linkTokensToKit(kitTokensOf(kit), kit.id);
    const thankYou = layout.thankYouContent;
    if (kit.thankYouContent && (!thankYou || thankYou === DEFAULT_THANK_YOU_CONTENT)) {
      layout.thankYouContent = kit.thankYouContent;
    }
    return { schema, brandKitId: kit.id };
  }
  const copy = unlinkTokens(tokens);
  if (copy) layout.tokens = copy;
  else delete layout.tokens;
  return { schema, brandKitId: null };
};
