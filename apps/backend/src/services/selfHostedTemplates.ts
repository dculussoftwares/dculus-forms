import { existsSync } from 'fs';
import path from 'path';
import { prisma } from '../lib/prisma.js';
import { isSelfHosted } from '../lib/edition.js';
import { logger } from '../lib/logger.js';
import { DEFAULT_SEED_DIR, loadCatalog } from '../publicTemplates/loadCatalog.js';
import { buildTemplateSchema } from '../publicTemplates/validate.js';
import { createTemplate } from './templateService.js';

/** The compiled app runs from dist/, so the seed data is found from the working directory there. */
const catalogDir = (): string | undefined =>
  [DEFAULT_SEED_DIR, path.resolve(process.cwd(), 'seed-data/public-templates')].find((dir) => existsSync(dir));

/**
 * Self-hosted: adds the built-in templates that are missing (matched by slug), so "Start from a
 * template" works on a new instance and upgrades bring new ones. Existing rows, hidden ones
 * included, are never changed. Photos are left out: fetching them needs Pexels/Pixabay keys.
 *
 * Never throws: an instance without templates still works.
 */
export async function ensureSelfHostedTemplates(dir: string | undefined = catalogDir()): Promise<number> {
  if (!isSelfHosted()) return 0;
  if (!dir) {
    logger.info('[SelfHosted] Built-in templates are not part of this build; skipping');
    return 0;
  }

  let added = 0;
  try {
    const rows = await prisma.formTemplate.findMany({ where: { slug: { not: null } }, select: { slug: true } });
    const existing = new Set(rows.map((row) => row.slug));
    for (const { def, file } of loadCatalog(dir)) {
      if (existing.has(def.slug)) continue;
      try {
        await createTemplate({
          name: def.name,
          description: def.description,
          category: def.category,
          formSchema: buildTemplateSchema(def),
          slug: def.slug,
          isPublic: false,
        });
        added += 1;
      } catch (error) {
        // Another replica starting at the same time may have added it first.
        logger.warn({ err: error, file }, '[SelfHosted] Could not add a built-in template');
      }
    }
    if (added > 0) logger.info(`[SelfHosted] Added ${added} built-in templates`);
  } catch (error) {
    logger.error({ err: error }, '[SelfHosted] Could not load the built-in templates');
  }
  return added;
}
