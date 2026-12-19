interface TemplateLike {
  name?: string | null;
  description?: string | null;
  category?: string | null;
}

/** Shortest description that still reads as real copy (stray entries have values like "omm"). */
const MIN_DESCRIPTION_LENGTH = 10;

/**
 * Guards the template pickers against leftover test rows: a template needs a name and at least a
 * category or a real description. Genuine templates always carry a category.
 */
export const isUsableTemplate = (template: TemplateLike | null | undefined): boolean => {
  if (!template?.name?.trim()) return false;
  const hasCategory = Boolean(template.category?.trim());
  const hasDescription = (template.description?.trim().length ?? 0) >= MIN_DESCRIPTION_LENGTH;
  return hasCategory || hasDescription;
};
