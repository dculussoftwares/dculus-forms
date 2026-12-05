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
    findDefault,
    create,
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
