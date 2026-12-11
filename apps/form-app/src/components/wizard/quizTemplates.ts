import { sanitizeQuizSettings } from '@dculus/types/quiz.js';
import type { GradeRelease, QuizSettings } from '@dculus/types';

/** A quiz template carries its quiz policy in `formSchema.settings.quiz` (see createForm). */
const templateQuizSettings = (template: any): QuizSettings | undefined => {
  const quiz = sanitizeQuizSettings(template?.formSchema?.settings?.quiz);
  return quiz?.enabled ? quiz : undefined;
};

/** The server turns a form made from this template into a quiz. */
export const isQuizEnabledTemplate = (template: any): boolean => Boolean(templateQuizSettings(template));

/** Quiz-enabled and has at least one answer key, so respondents actually get a score. */
export const isWorkingQuizTemplate = (template: any): boolean =>
  isQuizEnabledTemplate(template) &&
  (template.formSchema.pages ?? []).some((page: any) => (page.fields ?? []).some((field: any) => Boolean(field.grading)));

/**
 * The template's own quiz policy as starting values for the quiz details step. Deferred release
 * needs respondent identity, which a brand-new form does not have, so it starts as immediate.
 */
export const quizDefaultsFromTemplate = (template: any, fallbackPassThreshold: number) => {
  const quiz = templateQuizSettings(template);
  const gradeRelease: GradeRelease = quiz?.gradeRelease === 'never' ? 'never' : 'immediate';
  return { passThresholdPercent: quiz?.passThresholdPercent ?? fallbackPassThreshold, gradeRelease };
};

/** `settings.quiz` for createForm: the template's policy with the details step's choices on top. */
export const quizSettingsForTemplate = (
  template: any,
  overrides: { passThresholdPercent: number; gradeRelease: GradeRelease }
): QuizSettings => {
  // A release date only means something for 'scheduled', which the details step never offers
  return { ...templateQuizSettings(template)!, releaseAt: undefined, ...overrides };
};
