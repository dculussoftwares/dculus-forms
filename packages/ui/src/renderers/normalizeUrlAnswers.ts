import { FieldType, normalizeUrlValue, type FormPage, type FormResponsesByPage } from '@dculus/types';

/**
 * Completes every URL answer a respondent left without a scheme ("example.com" becomes
 * "https://example.com"); Enter can submit before the input's blur normalized it. Returns the
 * answers both page-grouped (for onFormComplete) and flat (for the submit and update callbacks).
 */
export const normalizeUrlAnswers = (
  pages: FormPage[],
  responses: FormResponsesByPage
): { byPage: FormResponsesByPage; flat: Record<string, unknown> } => {
  const urlFieldIds = new Set<string>();
  for (const page of pages) {
    for (const field of page.fields) {
      if (field.type === FieldType.URL_FIELD) urlFieldIds.add(field.id);
    }
  }
  const byPage: FormResponsesByPage = {};
  const flat: Record<string, unknown> = {};
  for (const [pageId, pageResponses] of Object.entries(responses)) {
    const normalizedPage: Record<string, unknown> = {};
    for (const [fieldId, value] of Object.entries(pageResponses)) {
      const normalizedUrl = urlFieldIds.has(fieldId) ? normalizeUrlValue(value) : null;
      normalizedPage[fieldId] = normalizedUrl !== null ? normalizedUrl : value;
      flat[fieldId] = normalizedPage[fieldId];
    }
    byPage[pageId] = normalizedPage;
  }
  return { byPage, flat };
};
