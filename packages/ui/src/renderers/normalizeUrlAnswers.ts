import {
  FieldType,
  normalizeAddressConfig,
  normalizeAddressValue,
  normalizeUrlValue,
  type FormPage,
  type FormResponsesByPage,
} from '@dculus/types';

/**
 * Completes every URL answer a respondent left without a scheme ("example.com" becomes
 * "https://example.com"); Enter can submit before the input's blur normalized it. An address is
 * stored trimmed with only its shown, filled-in parts ('' when nothing was entered). Returns the
 * answers both page-grouped (for onFormComplete) and flat (for the submit and update callbacks).
 */
export const normalizeUrlAnswers = (
  pages: FormPage[],
  responses: FormResponsesByPage
): { byPage: FormResponsesByPage; flat: Record<string, unknown> } => {
  const urlFieldIds = new Set<string>();
  const addressFieldParts = new Map<string, ReturnType<typeof normalizeAddressConfig>['shownParts']>();
  for (const page of pages) {
    for (const field of page.fields) {
      if (field.type === FieldType.URL_FIELD) urlFieldIds.add(field.id);
      if (field.type === FieldType.ADDRESS_FIELD) {
        addressFieldParts.set(field.id, normalizeAddressConfig(field as any).shownParts);
      }
    }
  }
  const byPage: FormResponsesByPage = {};
  const flat: Record<string, unknown> = {};
  for (const [pageId, pageResponses] of Object.entries(responses)) {
    const normalizedPage: Record<string, unknown> = {};
    for (const [fieldId, value] of Object.entries(pageResponses)) {
      const addressParts = addressFieldParts.get(fieldId);
      const normalizedUrl = urlFieldIds.has(fieldId) ? normalizeUrlValue(value) : null;
      normalizedPage[fieldId] =
        addressParts !== undefined
          ? normalizeAddressValue(value, addressParts)
          : normalizedUrl !== null
            ? normalizedUrl
            : value;
      flat[fieldId] = normalizedPage[fieldId];
    }
    byPage[pageId] = normalizedPage;
  }
  return { byPage, flat };
};
