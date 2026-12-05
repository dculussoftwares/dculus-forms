import { brandKitRepository } from '../../repositories/index.js';
import { sanitizeDesignTokens } from '@dculus/types';
import { GRAPHQL_ERROR_CODES } from '@dculus/types/graphql.js';
import { createGraphQLError } from '#graphql-errors';
import {
  BetterAuthContext,
  requireAuth,
  requireOrganizationMembership,
} from '../../middleware/better-auth-middleware.js';
import {
  applyBrandKitToForms,
  assertOwner,
  createBrandKit,
  deleteBrandKit,
  getBrandKitById,
  getDefaultBrandKit,
  isBrandLocked,
  listBrandKitForms,
  listBrandKits,
  setBrandLock,
  setDefaultBrandKit,
  setFormBrandKit,
  updateBrandKit,
  type BrandKitInput,
} from '../../services/brandKitService.js';
import {
  importBrandFromWebsite,
  importLogoFromUrl,
  paletteFromLogoKey,
} from '../../services/brandImportService.js';
import { checkFormAccess, PermissionLevel } from '../../services/formSharingService.js';
import { constructCdnUrl } from '../../utils/cdn.js';

type Context = { auth: BetterAuthContext };

type BrandKitRecord = {
  id: string;
  organizationId: string;
  tokens: unknown;
  updatedById: string | null;
  updatedAt: Date;
  linkedFormCount?: number;
};

const tokenUrl = (kit: BrandKitRecord, key: 'logoKey' | 'logoDarkKey' | 'markKey') => {
  const value = sanitizeDesignTokens(kit.tokens)?.[key];
  return value ? constructCdnUrl(value) : null;
};

/** Loads a kit and checks the caller belongs to its organisation; returns the caller's role. */
const loadKit = async (id: string, context: Context) => {
  requireAuth(context.auth);
  const kit = await getBrandKitById(id);
  const membership = await requireOrganizationMembership(context.auth, kit.organizationId);
  return { kit, role: membership.role as string };
};

export const brandKitResolvers = {
  Query: {
    /** The organisation's default kit (the one new forms use). */
    organizationBrandKit: async (_: unknown, { organizationId }: { organizationId: string }, context: Context) => {
      requireAuth(context.auth);
      await requireOrganizationMembership(context.auth, organizationId);
      return getDefaultBrandKit(organizationId);
    },

    organizationBrandSettings: async (_: unknown, { organizationId }: { organizationId: string }, context: Context) => {
      requireAuth(context.auth);
      await requireOrganizationMembership(context.auth, organizationId);
      const [kits, locked] = await Promise.all([listBrandKits(organizationId), isBrandLocked(organizationId)]);
      return { organizationId, locked, kits };
    },

    brandKitForms: async (_: unknown, { organizationId }: { organizationId: string }, context: Context) => {
      requireAuth(context.auth);
      const membership = await requireOrganizationMembership(context.auth, organizationId);
      assertOwner(membership.role);
      const forms = await listBrandKitForms(organizationId);
      return forms.map((form) => ({ ...form, updatedAt: form.updatedAt.toISOString() }));
    },

    brandLogoPalette: async (
      _: unknown,
      { organizationId, key }: { organizationId: string; key: string },
      context: Context
    ) => {
      requireAuth(context.auth);
      const membership = await requireOrganizationMembership(context.auth, organizationId);
      assertOwner(membership.role);
      return paletteFromLogoKey(organizationId, key);
    },
  },

  Mutation: {
    createOrganizationBrandKit: async (
      _: unknown,
      { organizationId, input, makeDefault }: { organizationId: string; input: BrandKitInput; makeDefault?: boolean | null },
      context: Context
    ) => {
      requireAuth(context.auth);
      const membership = await requireOrganizationMembership(context.auth, organizationId);
      return createBrandKit(organizationId, context.auth.user!.id, membership.role, { ...input, makeDefault });
    },

    updateOrganizationBrandKit: async (
      _: unknown,
      { id, input }: { id: string; input: BrandKitInput },
      context: Context
    ) => {
      const { kit, role } = await loadKit(id, context);
      return updateBrandKit(kit, context.auth.user!.id, role, input);
    },

    deleteOrganizationBrandKit: async (_: unknown, { id }: { id: string }, context: Context) => {
      const { kit, role } = await loadKit(id, context);
      return deleteBrandKit(kit, role);
    },

    setDefaultBrandKit: async (_: unknown, { id }: { id: string }, context: Context) => {
      const { kit, role } = await loadKit(id, context);
      return setDefaultBrandKit(kit, role);
    },

    setOrganizationBrandLock: async (
      _: unknown,
      {
        organizationId,
        locked,
        applyToUnlinkedForms,
      }: { organizationId: string; locked: boolean; applyToUnlinkedForms?: boolean | null },
      context: Context
    ) => {
      requireAuth(context.auth);
      const membership = await requireOrganizationMembership(context.auth, organizationId);
      return setBrandLock(organizationId, membership.role, locked, !!applyToUnlinkedForms);
    },

    setFormBrandKit: async (
      _: unknown,
      { formId, kitId }: { formId: string; kitId?: string | null },
      context: Context
    ) => {
      requireAuth(context.auth);
      const access = await checkFormAccess(context.auth.user!.id, formId, PermissionLevel.EDITOR);
      if (!access.hasAccess) {
        throw createGraphQLError('Access denied: editor access is required', GRAPHQL_ERROR_CODES.NO_ACCESS);
      }
      const organizationId = access.form.organizationId as string;
      const membership = await requireOrganizationMembership(context.auth, organizationId);
      await setFormBrandKit({ formId, formOrganizationId: organizationId, kitId: kitId ?? null, memberRole: membership.role });
      return true;
    },

    applyBrandKitToForms: async (
      _: unknown,
      { id, formIds }: { id: string; formIds: string[] },
      context: Context
    ) => {
      const { kit, role } = await loadKit(id, context);
      return applyBrandKitToForms(kit, role, formIds);
    },

    importBrandFromWebsite: async (
      _: unknown,
      { organizationId, url }: { organizationId: string; url: string },
      context: Context
    ) => {
      requireAuth(context.auth);
      const membership = await requireOrganizationMembership(context.auth, organizationId);
      assertOwner(membership.role);
      return importBrandFromWebsite(url);
    },

    importBrandLogo: async (
      _: unknown,
      { organizationId, url }: { organizationId: string; url: string },
      context: Context
    ) => {
      requireAuth(context.auth);
      const membership = await requireOrganizationMembership(context.auth, organizationId);
      assertOwner(membership.role);
      return importLogoFromUrl(organizationId, url);
    },
  },

  OrganizationBrandKit: {
    updatedAt: (kit: BrandKitRecord) => kit.updatedAt.toISOString(),
    tokens: (kit: BrandKitRecord) => sanitizeDesignTokens(kit.tokens) ?? { version: 1 },
    logoUrl: (kit: BrandKitRecord) => tokenUrl(kit, 'logoKey'),
    logoDarkUrl: (kit: BrandKitRecord) => tokenUrl(kit, 'logoDarkKey'),
    markUrl: (kit: BrandKitRecord) => tokenUrl(kit, 'markKey'),
    // Lists carry the count already; single-kit queries (the default kit) count on demand
    linkedFormCount: (kit: BrandKitRecord) => kit.linkedFormCount ?? brandKitRepository.countLinkedFormsForKit(kit.id),
  },
};
