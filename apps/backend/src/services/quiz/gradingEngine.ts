/**
 * Native Quiz — pure grading engine (Story 02, GitHub issue #291).
 *
 * Zero I/O and zero service imports — only @dculus/types. This keeps the
 * engine trivially unit-testable and reusable by submitResponse (Story 06),
 * a future regrade job, and preview.
 */
import { runInNewContext } from 'node:vm';
import { FieldType, evaluateConditions, formatYesNoValue, hasQuantifiedAlternation, normalizeUrlValue } from '@dculus/types';
import type { YesNoField } from '@dculus/types';
import { createRecallAnswerSource, resolveRecallText } from '@dculus/utils';
import type {
  FieldGrading,
  FillableFormField,
  FormField,
  FormSchema,
  GradingMode,
  QuestionGradeResult,
  QuizSettings,
} from '@dculus/types';
import safeRegex from 'safe-regex';

export interface GradeResult {
  score: number;
  maxScore: number;
  percentage: number;
  passed: boolean;
  status: 'AUTO_GRADED' | 'NEEDS_REVIEW';
  questions: QuestionGradeResult[];
}

const MAX_REGEX_PATTERN_LENGTH = 200;
// Defense-in-depth backstop: safe-regex's star-height heuristic has known
// false negatives, so also cap the string it runs against — bounds the
// worst case even for a pattern that slips past the heuristic.
const MAX_REGEX_INPUT_LENGTH = 500;
// Hard stop for a match that still backtracks catastrophically: the vm watchdog
// terminates the synchronous regex execution instead of blocking the event loop.
const REGEX_MATCH_TIMEOUT_MS = 50;

const matchRegexWithTimeout = (source: string, flags: string, input: string): boolean => {
  try {
    return runInNewContext('new RegExp(source, flags).test(input)', { source, flags, input }, {
      timeout: REGEX_MATCH_TIMEOUT_MS,
    }) === true;
  } catch {
    return false;
  }
};

const round2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

type GradableField = FillableFormField & { grading: FieldGrading };

const isGradableField = (field: FormField): field is GradableField => {
  if (field.deleted) return false;
  const grading = (field as Partial<FillableFormField>).grading;
  return !!grading && typeof grading === 'object';
};

/** Trim/coerce a submitted value to a comparable string; null/undefined -> ''. */
const toComparableString = (value: unknown): string => {
  if (value === null || value === undefined) return '';
  return String(value).trim();
};

/** Normalizes an array-or-scalar submitted value into a deduplicated string set. */
const toStringSet = (value: unknown): Set<string> => {
  const raw = Array.isArray(value) ? value : value === null || value === undefined ? [] : [value];
  const out = new Set<string>();
  for (const item of raw) {
    const s = String(item).trim();
    if (s.length > 0) out.add(s);
  }
  return out;
};

const normalizeText = (
  value: unknown,
  opts: NonNullable<FieldGrading['text']>
): string => {
  let s = value === null || value === undefined ? '' : String(value);
  if (opts.trimWhitespace !== false) s = s.trim();
  if (opts.collapseWhitespace !== false) s = s.replace(/\s+/g, ' ');
  if (!opts.caseSensitive) s = s.toLowerCase();
  if (opts.ignorePunctuation) s = s.replace(/[^\p{L}\p{N}\s]/gu, '');
  return s;
};

interface ModeOutcome {
  correct: boolean | null;
  points: number;
}

const gradeExact = (grading: FieldGrading, value: unknown): ModeOutcome => {
  const target = toComparableString(grading.acceptedAnswers[0]);
  const submitted = toComparableString(value);
  const correct = submitted.length > 0 && submitted === target;
  return { correct, points: correct ? grading.pointValue : 0 };
};

const gradeSet = (grading: FieldGrading, value: unknown): ModeOutcome => {
  const key = toStringSet(grading.acceptedAnswers);
  const picked = toStringSet(value);
  const scoring = grading.set?.scoring ?? 'all';
  const penalty = grading.set?.wrongSelectionPenalty ?? 1;

  const intersectionSize = [...picked].filter((v) => key.has(v)).length;
  const wrongSize = [...picked].filter((v) => !key.has(v)).length;

  if (scoring === 'all') {
    const correct = key.size === picked.size && intersectionSize === key.size;
    return { correct, points: correct ? grading.pointValue : 0 };
  }

  if (scoring === 'any') {
    const correct = intersectionSize >= 1;
    return { correct, points: correct ? grading.pointValue : 0 };
  }

  // partial
  if (key.size === 0) return { correct: false, points: 0 };
  const raw = (intersectionSize - penalty * wrongSize) / key.size;
  const points = round2(grading.pointValue * Math.max(0, raw));
  const correct = key.size === picked.size && intersectionSize === key.size;
  return { correct, points };
};

const gradeText = (grading: FieldGrading, value: unknown): ModeOutcome => {
  const opts = grading.text ?? {};

  if (opts.regex) {
    const normalized = normalizeText(value, { ...opts, caseSensitive: true, ignorePunctuation: false });
    const submitted = normalized.slice(0, MAX_REGEX_INPUT_LENGTH);
    const flags = opts.caseSensitive ? '' : 'i';
    const matched = grading.acceptedAnswers.some((pattern) => {
      if (typeof pattern !== 'string' || pattern.length === 0 || pattern.length > MAX_REGEX_PATTERN_LENGTH) {
        return false;
      }
      // safe-regex rejects catastrophic-backtracking shapes (nested/ambiguous
      // quantifiers, e.g. `(a+)+$`) by limiting star height — the anchoring
      // and length cap above don't bound that on their own.
      if (!safeRegex(pattern) || hasQuantifiedAlternation(pattern)) return false;
      return matchRegexWithTimeout(`^(?:${pattern})$`, flags, submitted);
    });
    return { correct: matched, points: matched ? grading.pointValue : 0 };
  }

  const submitted = normalizeText(value, opts);
  const matched =
    submitted.length > 0 &&
    grading.acceptedAnswers.some((answer) => normalizeText(answer, opts) === submitted);
  return { correct: matched, points: matched ? grading.pointValue : 0 };
};

const gradeNumeric = (grading: FieldGrading, value: unknown): ModeOutcome => {
  const submitted = Number(value);
  if (value === null || value === undefined || value === '' || Number.isNaN(submitted)) {
    return { correct: false, points: 0 };
  }

  const opts = grading.numeric;
  let correct: boolean;

  if (opts && (opts.min !== undefined || opts.max !== undefined)) {
    correct =
      (opts.min === undefined || submitted >= opts.min) &&
      (opts.max === undefined || submitted <= opts.max);
  } else {
    const target = Number(grading.acceptedAnswers[0]);
    if (opts?.tolerance !== undefined) {
      correct = !Number.isNaN(target) && Math.abs(submitted - target) <= opts.tolerance;
    } else if (opts?.tolerancePercent !== undefined) {
      const allowed = Math.abs(target) * (opts.tolerancePercent / 100);
      correct = !Number.isNaN(target) && Math.abs(submitted - target) <= allowed;
    } else {
      correct = !Number.isNaN(target) && submitted === target;
    }
  }

  return { correct, points: correct ? grading.pointValue : 0 };
};

const gradeManual = (): ModeOutcome => ({ correct: null, points: 0 });

/**
 * URL answers are stored normalized ("example.com" becomes "https://example.com"), so the key is
 * normalized the same way before comparing; the scheme and a trailing slash are ignored.
 */
const urlForGrading = (value: unknown): unknown => {
  const normalized = normalizeUrlValue(value);
  if (!normalized) return value;
  return normalized.replace(/^https?:\/\//i, '').replace(/\/+$/, '');
};

const gradeUrlText = (grading: FieldGrading, value: unknown): ModeOutcome =>
  gradeText(
    { ...grading, acceptedAnswers: grading.acceptedAnswers.map((a) => String(urlForGrading(a))) },
    urlForGrading(value)
  );

// An 'exact' key on a URL field (only reachable by bypassing the builder) compares normalized too
const gradeUrlExact = (grading: FieldGrading, value: unknown): ModeOutcome =>
  gradeExact(
    { ...grading, acceptedAnswers: grading.acceptedAnswers.map((a) => String(urlForGrading(a))) },
    urlForGrading(value)
  );

const gradeByMode = (mode: GradingMode, grading: FieldGrading, value: unknown): ModeOutcome => {
  switch (mode) {
    case 'exact':
      return gradeExact(grading, value);
    case 'set':
      return gradeSet(grading, value);
    case 'text':
      return gradeText(grading, value);
    case 'numeric':
      return gradeNumeric(grading, value);
    case 'manual':
      return gradeManual();
    default:
      return { correct: false, points: 0 };
  }
};

const feedbackFor = (grading: FieldGrading, correct: boolean | null): string | undefined => {
  if (correct === true) return grading.whenCorrect ?? grading.general;
  if (correct === false) return grading.whenIncorrect ?? grading.general;
  return grading.general;
};

/**
 * Fields the form's conditional logic hides for this answer set (including every field of a
 * hidden page). A hidden question was never shown, so it is left out of the grade entirely.
 * Any evaluation failure hides nothing: counting a question is the safer error.
 */
const hiddenFieldIdsFor = (schema: FormSchema, data: Record<string, unknown>): Set<string> => {
  const hidden = new Set<string>();
  if (!schema.conditions || schema.conditions.length === 0) return hidden;
  try {
    const byPage: Record<string, Record<string, unknown>> = {};
    for (const page of schema.pages) {
      byPage[page.id] = {};
      for (const field of page.fields) {
        if (Object.prototype.hasOwnProperty.call(data, field.id)) byPage[page.id][field.id] = data[field.id];
      }
    }
    const visibility = evaluateConditions(schema.conditions, byPage, schema);
    visibility.hiddenFieldIds.forEach((id) => hidden.add(id));
    for (const page of schema.pages) {
      if (visibility.hiddenPageIds.has(page.id)) page.fields.forEach((field) => hidden.add(field.id));
    }
  } catch {
    hidden.clear();
  }
  return hidden;
};

/**
 * Grades a submitted response against a form's answer keys. Pure and
 * side-effect free: same inputs always produce the same GradeResult.
 *
 * maxScore is the sum of the points of every keyed question the respondent could see (not hidden
 * by conditional logic), whether or not they answered it: a skipped question scores 0 against its
 * full points, so skipping never shrinks the denominator. Hidden questions are excluded from both
 * score and denominator. A skipped manually-graded question has nothing to review, so it scores 0
 * and does not force NEEDS_REVIEW.
 *
 * A grade with no points available (maxScore 0) has percentage 0 and only passes when the
 * pass threshold is 0 (an explicit "everyone passes" setting).
 */
export function gradeResponse(
  schema: FormSchema,
  settings: QuizSettings,
  data: Record<string, unknown>
): GradeResult {
  const questions: QuestionGradeResult[] = [];
  let score = 0;
  let maxScore = 0;
  let needsReview = false;
  // A question quoting an earlier answer is stored as this respondent saw it
  const recall = createRecallAnswerSource(schema, data);
  const hidden = hiddenFieldIdsFor(schema, data);

  for (const page of schema.pages) {
    for (const field of page.fields) {
      if (!isGradableField(field)) continue;
      if (hidden.has(field.id)) continue;

      const grading = field.grading;
      const answered = Object.prototype.hasOwnProperty.call(data, field.id);
      const value = answered ? data[field.id] : undefined;
      const isUrl = field.type === FieldType.URL_FIELD;
      const isUrlText = isUrl && grading.mode === 'text' && !grading.text?.regex;
      const isUrlExact = isUrl && grading.mode === 'exact';
      const { correct, points } = !answered && grading.mode === 'manual'
        ? { correct: false, points: 0 }
        : isUrlText
        ? gradeUrlText(grading, value)
        : isUrlExact
          ? gradeUrlExact(grading, value)
          : gradeByMode(grading.mode, grading, value);
      // Yes/No is stored as 'yes' / 'no'; the respondent saw (and should read back) the button labels
      const yesNoDisplay =
        field.type === FieldType.YES_NO_FIELD
          ? {
              submittedDisplay: formatYesNoValue(value, field as YesNoField) || undefined,
              acceptedDisplay: grading.acceptedAnswers.map((a) => formatYesNoValue(a, field as YesNoField) || a),
            }
          : {};
      const pointsAwarded = round2(points);

      score += pointsAwarded;
      maxScore += grading.pointValue;
      if (correct === null) needsReview = true;

      questions.push({
        fieldId: field.id,
        fieldLabel: resolveRecallText(field.label, recall),
        fieldType: field.type,
        mode: grading.mode,
        submittedValue: value,
        acceptedAnswers: grading.acceptedAnswers,
        correct,
        pointsAwarded,
        pointValue: grading.pointValue,
        autoPointsAwarded: pointsAwarded,
        feedbackShown: feedbackFor(grading, correct),
        ...yesNoDisplay,
      });
    }
  }

  const percentage = maxScore > 0 ? round2((score / maxScore) * 100) : 0;
  const passThreshold = settings.passThresholdPercent ?? 60;

  return {
    score: round2(score),
    maxScore,
    percentage,
    passed: percentage >= passThreshold,
    status: needsReview ? 'NEEDS_REVIEW' : 'AUTO_GRADED',
    questions,
  };
}
