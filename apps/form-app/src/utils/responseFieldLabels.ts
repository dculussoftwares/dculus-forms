import { FillableFormField, resolveLabelForDisplay, type FormSchema } from '@dculus/types';

type Translate = (key: string, options?: { values?: Record<string, string | number> }) => string;

/**
 * Display label for every fillable field in the schema, keyed by field id. Fields that share a
 * label (e.g. two "Short Text" questions on different pages) get a page suffix, plus the
 * position within the page when the page itself repeats the label, so columns stay tellable
 * apart in the table and the Columns menu.
 */
export function buildFieldDisplayLabels(schema: FormSchema, t: Translate): Map<string, string> {
  const entries: { id: string; label: string; page: number; indexOnPage: number }[] = [];
  schema.pages.forEach((page, pageIndex) => {
    let indexOnPage = 0;
    page.fields.forEach((field) => {
      if (!(field instanceof FillableFormField)) return;
      indexOnPage += 1;
      entries.push({
        id: field.id,
        label: resolveLabelForDisplay(field.label, schema),
        page: pageIndex + 1,
        indexOnPage,
      });
    });
  });

  const byLabel = new Map<string, typeof entries>();
  for (const entry of entries) {
    const list = byLabel.get(entry.label);
    if (list) list.push(entry);
    else byLabel.set(entry.label, [entry]);
  }

  const labels = new Map<string, string>();
  for (const entry of entries) {
    const group = byLabel.get(entry.label) ?? [];
    if (group.length < 2) {
      labels.set(entry.id, entry.label);
      continue;
    }
    const samePage = group.filter((g) => g.page === entry.page).length > 1;
    const suffix = samePage
      ? t('table.fieldResponses.duplicateSuffixPageField', {
          values: { page: entry.page, position: entry.indexOnPage },
        })
      : t('table.fieldResponses.duplicateSuffixPage', { values: { page: entry.page } });
    labels.set(entry.id, `${entry.label} (${suffix})`);
  }
  return labels;
}
