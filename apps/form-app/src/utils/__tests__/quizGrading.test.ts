import { FieldType } from '@dculus/types';
import { computeQuizSummary } from '../quizGrading';

jest.unmock('@dculus/types');

const page = (fields: any[]) => [{ id: 'p1', title: 'P', fields, order: 0 }] as any;

describe('computeQuizSummary', () => {
  it('does not count a manually graded Long Text question as needing an answer key', () => {
    const summary = computeQuizSummary(
      page([
        { id: 'a', type: FieldType.TEXT_AREA_FIELD },
        { id: 'b', type: FieldType.RADIO_FIELD },
      ])
    );
    expect(summary.questionCount).toBe(2);
    expect(summary.unkeyedCount).toBe(1);
  });

  it('still counts an unkeyed automatically graded question', () => {
    const summary = computeQuizSummary(
      page([{ id: 'b', type: FieldType.RADIO_FIELD, grading: { mode: 'exact', pointValue: 2, acceptedAnswers: [] } }])
    );
    expect(summary.unkeyedCount).toBe(1);
    expect(summary.totalPoints).toBe(0);
  });
});
