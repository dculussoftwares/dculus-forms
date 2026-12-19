import { FieldType, FIELD_TYPE_DEFAULT_GRADING_MODE, type FieldGrading, type GradingMode } from '@dculus/types';

/** Builds the default answer key for a field type the first time it's touched. */
export const createDefaultGrading = (fieldType: FieldType): FieldGrading => ({
  mode: (FIELD_TYPE_DEFAULT_GRADING_MODE as Partial<Record<FieldType, GradingMode>>)[fieldType] ?? 'manual',
  pointValue: 1,
  acceptedAnswers: [],
});

/**
 * The answer-key change for marking an option of a choice field correct (or not). Shared by the
 * settings panel and the choice rows of the card canvas, so both write the same key.
 */
export function markCorrectOption(
  fieldType: FieldType,
  grading: FieldGrading | undefined,
  option: string,
  checked: boolean,
  multiple = false
): Partial<FieldGrading> {
  const isImageChoice = fieldType === FieldType.IMAGE_CHOICE_FIELD;
  const isMultiple = fieldType === FieldType.CHECKBOX_FIELD || (isImageChoice && multiple);
  const set = grading?.set ?? { scoring: 'all' as const };
  if (isMultiple) {
    const accepted = grading?.acceptedAnswers ?? [];
    return {
      mode: 'set',
      acceptedAnswers: checked ? [...accepted, option] : accepted.filter((answer) => answer !== option),
      set,
    };
  }
  // A single-answer key is a toggle: clicking the correct option again clears it
  if (!checked) return isImageChoice ? { mode: 'set', acceptedAnswers: [], set } : { mode: 'exact', acceptedAnswers: [] };
  return isImageChoice
    ? { mode: 'set', acceptedAnswers: [option], set }
    : { mode: 'exact', acceptedAnswers: [option] };
}

/**
 * Options renamed in place between two versions of an option list, as old text -> new text. Only
 * a same-length edit where an option's old text is gone and its new text is new counts as a rename,
 * so reordering, adding or deleting options never remaps an answer key.
 */
export function detectOptionRenames(previous: string[], next: string[]): Map<string, string> {
  const renames = new Map<string, string>();
  if (previous.length !== next.length) return renames;
  previous.forEach((before, index) => {
    const after = next[index];
    if (before !== after && !next.includes(before) && !previous.includes(after)) renames.set(before, after);
  });
  return renames;
}

/** The answer key with renamed options mapped to their new text. */
export function renameAcceptedAnswers(grading: FieldGrading, renames: Map<string, string>): FieldGrading {
  if (renames.size === 0) return grading;
  return { ...grading, acceptedAnswers: (grading.acceptedAnswers ?? []).map((answer) => renames.get(answer) ?? answer) };
}
