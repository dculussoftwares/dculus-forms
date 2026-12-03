import { stripHtmlAndTruncate } from './index.js';
import { describe, it, expect } from 'vitest';
import { FieldType } from '@dculus/types';
import {
  createFieldLabelsMap,
  createRecallAnswerSource,
  formatRecallValue,
  resolveRecallHtml,
  resolveRecallText,
  type RecallAnswerSource,
} from './index';

const types: Record<string, FieldType> = {
  name: FieldType.TEXT_INPUT_FIELD,
  topics: FieldType.CHECKBOX_FIELD,
  session: FieldType.RADIO_FIELD,
  day: FieldType.DATE_FIELD,
  phone: FieldType.PHONE_NUMBER_FIELD,
  stars: FieldType.RATING_FIELD,
  cv: FieldType.FILE_UPLOAD_FIELD,
};

const source = (answers: Record<string, unknown>, hidden: string[] = []): RecallAnswerSource => ({
  getField: (id) => (types[id] ? { type: types[id] } : undefined),
  getAnswer: (id) => answers[id],
  isHidden: (id) => hidden.includes(id),
  locale: 'en-US',
});

describe('formatRecallValue', () => {
  it('formats each answer type for reading', () => {
    expect(formatRecallValue({ type: FieldType.CHECKBOX_FIELD }, ['Design', '', 'Talks'])).toBe('Design, Talks');
    expect(formatRecallValue({ type: FieldType.RADIO_FIELD }, 'Morning')).toBe('Morning');
    expect(formatRecallValue({ type: FieldType.DATE_FIELD }, '2025-01-05', { locale: 'en-US' })).toBe('January 5, 2025');
    expect(formatRecallValue({ type: FieldType.PHONE_NUMBER_FIELD }, '+14155552671')).toBe('+1 415 555 2671');
    expect(formatRecallValue({ type: FieldType.RATING_FIELD }, 4)).toBe('4');
    expect(formatRecallValue({ type: FieldType.NUMBER_FIELD }, 0)).toBe('0');
    expect(formatRecallValue({ type: FieldType.RANKING_FIELD }, ['B', 'A', 'C'])).toBe('B > A > C');
  });

  it('never quotes a file upload', () => {
    expect(formatRecallValue({ type: FieldType.FILE_UPLOAD_FIELD }, ['uploads/cv.pdf'])).toBe('');
  });
});

describe('resolveRecallText', () => {
  it('substitutes live answers', () => {
    expect(resolveRecallText('Thanks {{name}}! Which of {{topics}}?', source({ name: 'Ada', topics: ['A', 'B'] }))).toBe(
      'Thanks Ada! Which of A, B?'
    );
  });

  it('shows a blank, never the id, for empty, hidden and unknown references', () => {
    expect(resolveRecallText('Thanks {{name}}!', source({}))).toBe('Thanks!');
    expect(resolveRecallText('Thanks {{name}}!', source({ name: 'Ada' }, ['name']))).toBe('Thanks!');
    expect(resolveRecallText('Thanks {{gone}}!', source({}))).toBe('Thanks!');
  });

  it('keeps an answer as text, so markup in it stays inert', () => {
    const answer = '<img src=x onerror=alert(1)>';
    expect(resolveRecallText('Hi {{name}}', source({ name: answer }))).toBe(`Hi ${answer}`);
  });
});

describe('resolveRecallHtml', () => {
  it('escapes answers and resolves both tokens and mention pills', () => {
    const html =
      '<p>Hi {{name}} — <span data-lexical-beautiful-mention="true" data-lexical-beautiful-mention-trigger="@" data-lexical-beautiful-mention-value="session">@Session</span></p>';
    expect(resolveRecallHtml(html, source({ name: '<img onerror=alert(1)>', session: 'AM & PM' }))).toBe(
      '<p>Hi &lt;img onerror=alert(1)&gt; — AM &amp; PM</p>'
    );
  });

  it('returns HTML without references byte for byte', () => {
    const html = '<p>Welcome {to} our form</p>';
    expect(resolveRecallHtml(html, source({}))).toBe(html);
  });
});

describe('createFieldLabelsMap', () => {
  it('gives labels that quote an answer a readable form', () => {
    const schema = {
      pages: [{ fields: [{ id: 'name', label: 'Full name' }, { id: 'q', label: 'Thanks {{name}}!' }] }],
    };
    expect(createFieldLabelsMap(schema)).toEqual({ name: 'Full name', q: 'Thanks [Full name]!' });
  });
});

describe('createRecallAnswerSource', () => {
  it('quotes a submitted answer by field id and ignores deleted fields', () => {
    const schema = {
      pages: [
        {
          id: 'p1',
          title: 'P',
          order: 0,
          fields: [
            { id: 'name', type: FieldType.TEXT_INPUT_FIELD },
            { id: 'old', type: FieldType.TEXT_INPUT_FIELD, deleted: true },
          ],
        },
      ],
    } as unknown as Parameters<typeof createRecallAnswerSource>[0];
    const source = createRecallAnswerSource(schema, { name: 'Ada', old: 'x' });
    expect(resolveRecallText('Thanks {{name}}{{old}}!', source)).toBe('Thanks Ada!');
  });
});

describe('stripHtmlAndTruncate with field pills', () => {
  it('keeps a pill as its token instead of leaking "@<fieldId>"', () => {
    const html =
      '<p><span>Welcome </span><span data-lexical-beautiful-mention="true" data-lexical-beautiful-mention-trigger="@" data-lexical-beautiful-mention-value="fQq9k1CHKP">@fQq9k1CHKP</span></p>';
    expect(stripHtmlAndTruncate(html, 200)).toBe('Welcome {{fQq9k1CHKP}}');
  });
});
