import type { Prisma } from '#prisma-client';
import { resolvePrisma, type RepositoryContext } from './baseRepository.js';

export interface BrandKitWriteData {
  name?: string;
  tokens?: Prisma.InputJsonValue;
  thankYouContent?: string | null;
  emailSenderName?: string | null;
  sourceUrl?: string | null;
}

/**
 * The interactive transactions below lock the organisation row first. The Prisma defaults
 * (2s to get a connection, 5s to finish) are too tight for a cold pooled connection, where the
 * very first "New kit" failed with an internal server error.
 */
const TRANSACTION_OPTIONS = { maxWait: 10_000, timeout: 15_000 };

/**
 * Factory for OrganizationBrandKit data access. An organisation holds several
 * kits; at most one is its default.
 */
export const createBrandKitRepository = (context?: RepositoryContext) => {
  const prisma = resolvePrisma(context);

  const listByOrganization = (organizationId: string) =>
    prisma.organizationBrandKit.findMany({
      where: { organizationId },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
    });

  const countByOrganization = (organizationId: string) =>
    prisma.organizationBrandKit.count({ where: { organizationId } });

  /** A kit of the organisation with this name (case-insensitive), other than `exceptId`. */
  const findByName = (organizationId: string, name: string, exceptId?: string) =>
    prisma.organizationBrandKit.findFirst({
      where: {
        organizationId,
        name: { equals: name, mode: 'insensitive' },
        ...(exceptId ? { id: { not: exceptId } } : {}),
      },
      select: { id: true },
    });

  const findById = (id: string) => prisma.organizationBrandKit.findUnique({ where: { id } });

  const findDefault = (organizationId: string) =>
    prisma.organizationBrandKit.findFirst({
      where: { organizationId },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
    });

  const create = (organizationId: string, data: BrandKitWriteData & { isDefault: boolean }, updatedById: string | null) =>
    prisma.organizationBrandKit.create({
      data: {
        organizationId,
        name: data.name ?? 'Brand kit',
        tokens: data.tokens ?? { version: 1 },
        thankYouContent: data.thankYouContent ?? null,
        emailSenderName: data.emailSenderName ?? null,
        sourceUrl: data.sourceUrl ?? null,
        isDefault: data.isDefault,
        updatedById,
      },
    });

  /**
   * Creates a kit within the organisation's limit. The organisation row is
   * locked for the transaction, so concurrent creates cannot both pass the
   * limit or both become the first (default) kit. Returns null at the limit.
   */
  const createWithinLimit = (
    organizationId: string,
    data: BrandKitWriteData,
    updatedById: string | null,
    options: { makeDefault: boolean; max: number }
  ) =>
    prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "organization" WHERE id = ${organizationId} FOR UPDATE`;
      const count = await tx.organizationBrandKit.count({ where: { organizationId } });
      if (count >= options.max) return null;
      const isDefault = count === 0 || options.makeDefault;
      if (isDefault) {
        await tx.organizationBrandKit.updateMany({ where: { organizationId, isDefault: true }, data: { isDefault: false } });
      }
      return tx.organizationBrandKit.create({
        data: {
          organizationId,
          name: data.name ?? 'Brand kit',
          tokens: data.tokens ?? { version: 1 },
          thankYouContent: data.thankYouContent ?? null,
          emailSenderName: data.emailSenderName ?? null,
          sourceUrl: data.sourceUrl ?? null,
          isDefault,
          updatedById,
        },
      });
    }, TRANSACTION_OPTIONS);

  /**
   * Deletes a kit; when no default is left, the oldest remaining kit becomes
   * the default (decided after the delete, so a concurrent "make default"
   * cannot leave the organisation without one). Returns the kits left.
   */
  const deleteAndKeepDefault = (organizationId: string, id: string) =>
    prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "organization" WHERE id = ${organizationId} FOR UPDATE`;
      await tx.organizationBrandKit.delete({ where: { id } });
      const remaining = await tx.organizationBrandKit.findMany({
        where: { organizationId },
        orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
        select: { id: true, isDefault: true },
      });
      if (remaining.length > 0 && !remaining[0].isDefault) {
        await tx.organizationBrandKit.update({ where: { id: remaining[0].id }, data: { isDefault: true } });
      }
      return remaining.length;
    }, TRANSACTION_OPTIONS);

  const getFormKitId = async (formId: string) =>
    (await prisma.form.findUnique({ where: { id: formId }, select: { brandKitId: true } }))?.brandKitId ?? null;

  const countLinkedFormsForKit = (brandKitId: string) =>
    prisma.form.count({ where: { brandKitId, deletedAt: null } });

  const update = (id: string, data: BrandKitWriteData, updatedById: string | null) =>
    prisma.organizationBrandKit.update({ where: { id }, data: { ...data, updatedById } });

  const setDefault = (organizationId: string, id: string) =>
    prisma.$transaction([
      prisma.organizationBrandKit.updateMany({ where: { organizationId, isDefault: true }, data: { isDefault: false } }),
      prisma.organizationBrandKit.update({ where: { id }, data: { isDefault: true } }),
    ]);

  const deleteById = (id: string) => prisma.organizationBrandKit.delete({ where: { id } });

  /** Linked (not deleted) form counts per kit. */
  const countLinkedForms = async (organizationId: string): Promise<Map<string, number>> => {
    const rows = await prisma.form.groupBy({
      by: ['brandKitId'],
      where: { organizationId, deletedAt: null, brandKitId: { not: null } },
      _count: { _all: true },
    });
    return new Map(rows.map((row) => [row.brandKitId as string, row._count._all]));
  };

  const listLinkedFormIds = async (brandKitId: string) =>
    (await prisma.form.findMany({ where: { brandKitId }, select: { id: true } })).map((f) => f.id);

  const setFormKit = (formId: string, brandKitId: string | null) =>
    prisma.form.update({ where: { id: formId }, data: { brandKitId } });

  const isOrganizationLocked = async (organizationId: string) =>
    (await prisma.organization.findUnique({ where: { id: organizationId }, select: { brandLocked: true } }))
      ?.brandLocked ?? false;

  const setOrganizationLocked = (organizationId: string, locked: boolean) =>
    prisma.organization.update({ where: { id: organizationId }, data: { brandLocked: locked } });

  const listOrganizationForms = (organizationId: string) =>
    prisma.form.findMany({
      where: { organizationId, deletedAt: null },
      select: { id: true, title: true, brandKitId: true, updatedAt: true, isPublished: true },
      orderBy: { updatedAt: 'desc' },
    });

  return {
    listByOrganization,
    countByOrganization,
    findById,
    findByName,
    findDefault,
    create,
    createWithinLimit,
    deleteAndKeepDefault,
    getFormKitId,
    countLinkedFormsForKit,
    update,
    setDefault,
    deleteById,
    countLinkedForms,
    listLinkedFormIds,
    setFormKit,
    isOrganizationLocked,
    setOrganizationLocked,
    listOrganizationForms,
  };
};

export type BrandKitRepository = ReturnType<typeof createBrandKitRepository>;

export const brandKitRepository = createBrandKitRepository();
