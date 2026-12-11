/**
 * Minimal template seeder for CI E2E tests — no S3 uploads required.
 * Seeds templates with empty background images so the form builder has templates to pick from.
 */
import 'dotenv/config';
import { seedTemplates } from './seed-templates.js';
import { logger } from '../lib/logger.js';
import { loadCatalog } from '../publicTemplates/loadCatalog.js';
import { buildTemplateSchema } from '../publicTemplates/validate.js';
import { createTemplate } from '../services/templateService.js';

async function main() {
  logger.info('🌱 Seeding templates for CI E2E (no S3)...');
  // Pass empty uploadedFiles — templates will be created without background images
  await seedTemplates([]);
  // E2E "quiz from template" needs one working quiz template (the public one, without its photo)
  const triviaEntry = loadCatalog().find((entry) => entry.def.slug === 'trivia-quiz');
  if (!triviaEntry) throw new Error("Public template catalog has no 'trivia-quiz' entry (needed by the quiz-from-template E2E)");
  const { def } = triviaEntry;
  await createTemplate({
    name: def.name,
    description: def.description,
    category: def.category,
    formSchema: buildTemplateSchema(def),
  });
  logger.info('✅ CI template seeding complete');
}

main().catch((e) => {
  console.error('Template seed failed (non-fatal):', e.message);
  process.exit(0); // non-fatal — tests can still run without background images
});
