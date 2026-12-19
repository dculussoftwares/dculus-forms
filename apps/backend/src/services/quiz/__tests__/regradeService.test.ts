import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  FieldType,
  FillableFormFieldValidation,
  RadioField,
  TextAreaField,
  TextFieldValidation,
  type FieldGrading,
  type FormLayout,
  type FormSchema,
  type QuestionGradeResult,
  type QuizSettings,
} from '@dculus/types';
import {
  loadQuizGradingContext,
  regradeAfterEdit,
  regradeFormResponses,
  regradeResponseRecord,
} from '../regradeService.js';
import { responseGradeRepository, responseRepository, formRepository } from '../../../repositories/index.js';
import { saveGrade } from '../gradingService.js';
import { getFormSchemaFromHocuspocus } from '../../hocuspocus.js';

vi.mock('../../../repositories/index.js');
vi.mock('../gradingService.js', () => ({ saveGrade: vi.fn(async (input) => ({ ...input })) }));
vi.mock('../../hocuspocus.js', () => ({ getFormSchemaFromHocuspocus: vi.fn() }));

const settings: QuizSettings = {
  enabled: true,
  passThresholdPercent: 50,
  gradeRelease: 'immediate',
  respondentVisibility: {
    totalScore: true,
    perQuestionCorrectness: true,
    correctAnswers: false,
    pointValues: false,
    feedback: false,
    passFailBadge: true,
  },
};

const radio = (id: string, grading: FieldGrading) => {
  const f = new RadioField(id, id, '', '', '', new FillableFormFieldValidation(false), ['A', 'B']);
  (f as unknown as { grading: FieldGrading }).grading = grading;
  return f;
};

const essay = (id: string, points: number) => {
  const f = new TextAreaField(id, id, '', '', '', '', new TextFieldValidation(false));
  (f as unknown as { grading: FieldGrading }).grading = { mode: 'manual', pointValue: points, acceptedAnswers: [] };
  return f;
};

const schemaOf = (fields: any[]): FormSchema => ({
  pages: [{ id: 'p1', title: 'P', fields, order: 0 }],
  layout: {} as FormLayout,
  isShuffleEnabled: false,
});

const keyed = (answer: string, pointValue = 10): FieldGrading => ({ mode: 'exact', pointValue, acceptedAnswers: [answer] });

const ctx = (fields: any[], s: QuizSettings = settings) => ({ schema: schemaOf(fields), settings: s });

const savedInput = () => vi.mocked(saveGrade).mock.calls.at(-1)![0];

const storedGrade = (over: Record<string, unknown> = {}) =>
  ({
    responseId: 'r1',
    formId: 'f1',
    status: 'AUTO_GRADED',
    gradedById: null,
    releasedAt: null,
    schemaVersion: 1,
    attemptNumber: 1,
    integrity: null,
    detail: [],
    ...over,
  }) as any;

beforeEach(() => {
  vi.clearAllMocks();
});

describe('regradeResponseRecord', () => {
  it('recomputes the score from the edited answers', async () => {
    const context = ctx([radio('q1', keyed('A')), radio('q2', keyed('B'))]);
    await regradeResponseRecord('r1', { q1: 'A', q2: 'A' }, context, storedGrade());
    expect(savedInput()).toMatchObject({ score: 10, maxScore: 20, percentage: 50, passed: true });

    await regradeResponseRecord('r1', { q1: 'B', q2: 'A' }, context, storedGrade());
    expect(savedInput()).toMatchObject({ score: 0, maxScore: 20, percentage: 0, passed: false });
  });

  it('keeps the full maxScore when the edit blanks an answer', async () => {
    const context = ctx([radio('q1', keyed('A')), radio('q2', keyed('B'))]);
    await regradeResponseRecord('r1', { q1: 'A' }, context, storedGrade());
    expect(savedInput()).toMatchObject({ score: 10, maxScore: 20 });
  });

  it('picks up changed keys, points and threshold', async () => {
    await regradeResponseRecord('r1', { q1: 'A' }, ctx([radio('q1', keyed('B', 4))], { ...settings, passThresholdPercent: 100 }), storedGrade());
    expect(savedInput()).toMatchObject({ score: 0, maxScore: 4, passed: false });

    await regradeResponseRecord('r1', { q1: 'A' }, ctx([radio('q1', keyed('A', 4))], { ...settings, passThresholdPercent: 100 }), storedGrade());
    expect(savedInput()).toMatchObject({ score: 4, maxScore: 4, passed: true });
  });

  it('keeps a manual override when the answer is unchanged, clamped to the new points', async () => {
    const override: QuestionGradeResult = {
      fieldId: 'q1',
      fieldLabel: 'q1',
      fieldType: FieldType.TEXT_AREA_FIELD,
      mode: 'manual',
      submittedValue: 'my essay',
      acceptedAnswers: [],
      correct: true,
      pointsAwarded: 8,
      pointValue: 10,
      autoPointsAwarded: 0,
      overriddenBy: 'grader-1',
      graderComment: 'good',
    };
    const existing = storedGrade({ status: 'REVIEWED', detail: [override], gradedById: 'grader-1' });

    await regradeResponseRecord('r1', { q1: 'my essay' }, ctx([essay('q1', 5)]), existing);
    const kept = savedInput();
    expect(kept.detail[0]).toMatchObject({ overriddenBy: 'grader-1', pointsAwarded: 5, graderComment: 'good' });
    expect(kept.status).toBe('REVIEWED');
    expect(kept.score).toBe(5);

    await regradeResponseRecord('r1', { q1: 'a different essay' }, ctx([essay('q1', 5)]), existing);
    const dropped = savedInput();
    expect(dropped.detail[0].overriddenBy).toBeUndefined();
    expect(dropped.status).toBe('NEEDS_REVIEW');
  });

  it('does not report a response with nothing to score as a pass unless the threshold is 0', async () => {
    await regradeResponseRecord('r1', {}, ctx([]), storedGrade());
    expect(savedInput()).toMatchObject({ maxScore: 0, percentage: 0, passed: false });

    await regradeResponseRecord('r1', {}, ctx([], { ...settings, passThresholdPercent: 0 }), storedGrade());
    expect(savedInput().passed).toBe(true);
  });
});

describe('regradeAfterEdit', () => {
  it('regrades from the stored answers of the edited response', async () => {
    vi.mocked(responseRepository.findUnique).mockResolvedValue({ id: 'r1', formId: 'f1', data: { q1: 'A' } } as any);
    vi.mocked(formRepository.findUnique).mockResolvedValue({ settings: { quiz: settings }, formSchema: null } as any);
    vi.mocked(getFormSchemaFromHocuspocus).mockResolvedValue(schemaOf([radio('q1', keyed('A'))]));
    vi.mocked(responseGradeRepository.findByResponseId).mockResolvedValue(storedGrade());

    await regradeAfterEdit('r1');
    expect(savedInput()).toMatchObject({ responseId: 'r1', score: 10, maxScore: 10, passed: true });
  });

  it('does nothing for a form that is not a quiz', async () => {
    vi.mocked(responseRepository.findUnique).mockResolvedValue({ id: 'r1', formId: 'f1', data: {} } as any);
    vi.mocked(formRepository.findUnique).mockResolvedValue({ settings: {}, formSchema: null } as any);
    expect(await regradeAfterEdit('r1')).toBeNull();
    expect(saveGrade).not.toHaveBeenCalled();
  });

  it('never throws when grading fails', async () => {
    vi.mocked(responseRepository.findUnique).mockRejectedValue(new Error('db down'));
    await expect(regradeAfterEdit('r1')).resolves.toBeNull();
  });
});

describe('regradeFormResponses', () => {
  it('regrades every response in batches and counts failures', async () => {
    vi.mocked(formRepository.findUnique).mockResolvedValue({ settings: { quiz: settings }, formSchema: null } as any);
    vi.mocked(getFormSchemaFromHocuspocus).mockResolvedValue(schemaOf([radio('q1', keyed('A'))]));
    vi.mocked(responseRepository.findMany).mockResolvedValueOnce([
      { id: 'r1', data: { q1: 'A' } },
      { id: 'r2', data: { q1: 'B' } },
      { id: 'r3', data: {} },
    ] as any);
    vi.mocked(responseGradeRepository.findMany).mockResolvedValue([]);
    vi.mocked(saveGrade).mockImplementationOnce(async (i: any) => i).mockImplementationOnce(async () => {
      throw new Error('boom');
    });

    const result = await regradeFormResponses('f1');
    expect(result).toEqual({ regradedCount: 2, failedCount: 1 });
    expect(saveGrade).toHaveBeenCalledTimes(3);
  });

  it('is a no-op when quiz mode is off', async () => {
    vi.mocked(formRepository.findUnique).mockResolvedValue({ settings: {}, formSchema: null } as any);
    expect(await regradeFormResponses('f1')).toEqual({ regradedCount: 0, failedCount: 0 });
    expect(await loadQuizGradingContext('f1')).toBeNull();
  });
});
