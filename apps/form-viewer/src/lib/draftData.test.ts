import { describe, it, expect } from 'vitest';
import { FieldType, PageModeType, type FormSchema } from '@dculus/types';
import { buildPageResponses, draftDataKey, classicEditSchema, pruneDraftData, resolveResumePageId, resolveResumePosition } from './draftData';

const schema = {
  pages: [
    {
      id: 'p1',
      fields: [
        { id: 'name', type: FieldType.TEXT_INPUT_FIELD },
        { id: 'colour', type: FieldType.RADIO_FIELD, options: ['Red', 'Blue'] },
        { id: 'tags', type: FieldType.CHECKBOX_FIELD, options: ['a', 'b'] },
        { id: 'cv', type: FieldType.FILE_UPLOAD_FIELD },
        { id: 'intro', type: FieldType.RICH_TEXT_FIELD },
      ],
    },
    {
      id: 'p2',
      fields: [
        { id: 'age', type: FieldType.NUMBER_FIELD },
        { id: 'score', type: FieldType.RATING_FIELD, ratingStyle: 'scale', minValue: 0, maxValue: 10 },
        { id: 'gone', type: FieldType.TEXT_INPUT_FIELD, deleted: true },
      ],
    },
  ],
} as unknown as FormSchema;

describe('pruneDraftData', () => {
  it('drops empty seeds, files and non-primitive values', () => {
    const file = new File(['x'], 'cv.pdf');
    expect(
      pruneDraftData({
        name: 'Ada',
        blank: '',
        none: null,
        empty: [],
        tags: ['a'],
        cv: [file],
        nested: { a: 1 },
        age: 36,
      })
    ).toEqual({ name: 'Ada', tags: ['a'], age: 36 });
  });

  it('keeps the keys of uploaded files and drops the files still uploading', () => {
    const file = new File(['x'], 'cv.pdf');
    expect(pruneDraftData({ cv: ['files/form-response/f1/a.pdf', file] })).toEqual({
      cv: ['files/form-response/f1/a.pdf'],
    });
  });

  it('prunes an untouched form to nothing', () => {
    expect(pruneDraftData({ name: '', tags: [] })).toEqual({});
  });
});

describe('draftDataKey', () => {
  it('ignores key order', () => {
    expect(draftDataKey({ a: 1, b: 2 })).toBe(draftDataKey({ b: 2, a: 1 }));
    expect(draftDataKey({ a: 1 })).not.toBe(draftDataKey({ a: 2 }));
  });
});

describe('buildPageResponses', () => {
  it('maps saved answers back onto their pages', () => {
    expect(buildPageResponses(schema, { name: 'Ada', colour: 'Blue', tags: ['b'], age: 36 })).toEqual({
      p1: { name: 'Ada', colour: 'Blue', tags: ['b'] },
      p2: { age: 36 },
    });
  });

  it('drops answers that no longer fit the form', () => {
    expect(
      buildPageResponses(schema, {
        colour: 'Green', // option removed
        tags: ['a', 'z'], // one option removed
        gone: 'x', // field deleted
        unknown: 'y', // field never existed
        cv: ['key'], // files are never restored
        name: { not: 'text' }, // type changed
      })
    ).toEqual({ p1: { tags: ['a'] } });
  });

  it('restores stored upload keys only when asked to', () => {
    expect(buildPageResponses(schema, { cv: ['forms/f1/cv.pdf'] }, { keepFiles: true })).toEqual({
      p1: { cv: ['forms/f1/cv.pdf'] },
    });
    expect(buildPageResponses(schema, { cv: [{ not: 'a key' }] }, { keepFiles: true })).toEqual({});
  });

  it("restores a draft's uploaded file keys, and nothing else that claims to be a file", () => {
    const key = 'files/form-response/f1/1764000000000-0b4c1b8e-6f8e-4c55-9f6c-1d2b3c4d5e6f-cv.pdf';
    expect(buildPageResponses(schema, { cv: [key] })).toEqual({ p1: { cv: [key] } });
    expect(buildPageResponses(schema, { cv: ['forms/f1/cv.pdf', 'files/form-response/../x'] })).toEqual({});
  });

  it('drops scalar answers whose field changed between text and number', () => {
    expect(buildPageResponses(schema, { name: 42, age: '36' })).toEqual({});
  });
});

describe('resolveResumePageId', () => {
  it('returns the saved page only while it still exists', () => {
    expect(resolveResumePageId(schema, 'p2')).toBe('p2');
    expect(resolveResumePageId(schema, 'removed')).toBeUndefined();
    expect(resolveResumePageId(schema, null)).toBeUndefined();
  });
});

describe('buildPageResponses: rating field', () => {
  it('restores a whole number inside the range, including 0', () => {
    expect(buildPageResponses(schema, { score: 0 }).p2).toEqual({ score: 0 });
    expect(buildPageResponses(schema, { score: 10 }).p2).toEqual({ score: 10 });
  });

  it('drops a rating that no longer fits the field', () => {
    expect(buildPageResponses(schema, { score: 11 })).toEqual({});
    expect(buildPageResponses(schema, { score: 3.5 })).toEqual({});
    expect(buildPageResponses(schema, { score: '7' })).toEqual({});
  });
});

describe('buildPageResponses: url, time and yes/no fields', () => {
  const newSchema = {
    pages: [
      {
        id: 'p1',
        fields: [
          { id: 'site', type: FieldType.URL_FIELD },
          { id: 'when', type: FieldType.TIME_FIELD, minTime: '09:00', maxTime: '17:00' },
          { id: 'ok', type: FieldType.YES_NO_FIELD },
        ],
      },
    ],
  } as unknown as FormSchema;

  it('restores valid answers (a scheme-less address is completed)', () => {
    expect(buildPageResponses(newSchema, { site: 'https://a.com', when: '10:15', ok: 'no' }).p1).toEqual({
      site: 'https://a.com',
      when: '10:15',
      ok: 'no',
    });
    expect(buildPageResponses(newSchema, { site: 'example.com' }).p1).toEqual({ site: 'https://example.com' });
  });

  it('drops anything that no longer fits, so editing a response never submits a blank over it', () => {
    expect(buildPageResponses(newSchema, { site: 'javascript:alert(1)', when: '20:00', ok: true })).toEqual({});
    expect(buildPageResponses(newSchema, { when: '9:30', ok: 'Yes' })).toEqual({});
    expect(buildPageResponses(newSchema, { site: 5, when: 930, ok: 1 })).toEqual({});
  });

  it('keeps yes and no through pruning like any other string answer', () => {
    expect(pruneDraftData({ ok: 'yes', when: '', site: '' })).toEqual({ ok: 'yes' });
  });
});

describe('buildPageResponses: slider and image choice fields', () => {
  const sliderSchema = {
    pages: [
      {
        id: 'p1',
        fields: [
          { id: 'lvl', type: FieldType.SLIDER_FIELD, minValue: 10, maxValue: 50, step: 5 },
          { id: 'pick', type: FieldType.IMAGE_CHOICE_FIELD, options: ['Cat', 'Dog', 'Bird'], multiple: false },
          { id: 'many', type: FieldType.IMAGE_CHOICE_FIELD, options: ['Cat', 'Dog', 'Bird'], multiple: true },
        ],
      },
    ],
  } as unknown as FormSchema;

  it('restores valid answers, including 0 on a range that starts at 0', () => {
    expect(buildPageResponses(sliderSchema, { lvl: 25, pick: ['Dog'], many: ['Bird', 'Cat'] }).p1).toEqual({
      lvl: 25,
      pick: ['Dog'],
      many: ['Bird', 'Cat'],
    });
    const zero = {
      pages: [{ id: 'p1', fields: [{ id: 'z', type: FieldType.SLIDER_FIELD, minValue: 0, maxValue: 10, step: 1 }] }],
    } as unknown as FormSchema;
    expect(buildPageResponses(zero, { z: 0 }).p1).toEqual({ z: 0 });
  });

  it('drops answers that no longer fit, so editing a response never submits a blank over them', () => {
    expect(buildPageResponses(sliderSchema, { lvl: 12 })).toEqual({});
    expect(buildPageResponses(sliderSchema, { lvl: 60 })).toEqual({});
    expect(buildPageResponses(sliderSchema, { lvl: '25' })).toEqual({});
    expect(buildPageResponses(sliderSchema, { pick: ['Gone'], many: 'Cat' })).toEqual({});
  });

  it('keeps only the options that still exist, and one pick on a single-pick field', () => {
    expect(buildPageResponses(sliderSchema, { many: ['Cat', 'Gone', 'Cat'] }).p1).toEqual({ many: ['Cat'] });
    expect(buildPageResponses(sliderSchema, { pick: ['Cat', 'Dog'] }).p1).toEqual({ pick: ['Cat'] });
  });

  it('keeps a slider answer of 0 through pruning', () => {
    expect(pruneDraftData({ lvl: 0, pick: [] })).toEqual({ lvl: 0 });
  });
});

describe('signature and matrix answers', () => {
  const sm = {
    pages: [
      {
        id: 'p1',
        fields: [
          { id: 'sig', type: FieldType.SIGNATURE_FIELD },
          {
            id: 'mx',
            type: FieldType.MATRIX_FIELD,
            rows: [{ id: 'r1', label: 'A' }, { id: 'r2', label: 'B' }],
            columns: [{ id: 'c1', label: 'Low' }, { id: 'c2', label: 'High' }],
          },
        ],
      },
    ],
  } as unknown as FormSchema;
  const key = 'files/form-response/f1/1712345678901-11111111-1111-1111-1111-111111111111-signature.png';

  it('saves a matrix answer in a draft but skips an empty one', () => {
    expect(pruneDraftData({ mx: { r1: 'c1' } })).toEqual({ mx: { r1: 'c1' } });
    expect(pruneDraftData({ mx: {} })).toEqual({});
  });

  it('restores only rows and columns that still exist', () => {
    const restored = buildPageResponses(sm, { mx: { r1: 'c2', r2: 'gone', r9: 'c1' } });
    expect(restored).toEqual({ p1: { mx: { r1: 'c2' } } });
  });

  it('restores a stored signature key only for a submitted response', () => {
    expect(buildPageResponses(sm, { sig: [key] })).toEqual({});
    expect(buildPageResponses(sm, { sig: [key] }, { keepFiles: true })).toEqual({ p1: { sig: [key] } });
  });
});

describe('buildPageResponses: address and ranking fields', () => {
  const schema = {
    pages: [
      {
        id: 'p1',
        fields: [
          { id: 'home', type: FieldType.ADDRESS_FIELD, shownParts: ['line1', 'city', 'country'] },
          { id: 'order', type: FieldType.RANKING_FIELD, options: ['A', 'B', 'C'] },
        ],
      },
    ],
  } as unknown as FormSchema;

  it('restores an address object (trimmed, only the parts shown now) and a full ranking', () => {
    expect(
      buildPageResponses(schema, {
        home: { line1: ' 1 Main St ', city: 'Chennai', state: 'TN' },
        order: ['C', 'A', 'B'],
      }).p1
    ).toEqual({ home: { line1: '1 Main St', city: 'Chennai' }, order: ['C', 'A', 'B'] });
  });

  it('drops an address with nothing in it and anything that is not an object', () => {
    expect(buildPageResponses(schema, { home: { line1: '  ' } })).toEqual({});
    expect(buildPageResponses(schema, { home: '1 Main St' })).toEqual({});
    expect(buildPageResponses(schema, { home: ['x'] })).toEqual({});
  });

  it('drops a ranking that no longer fits the options, so editing never submits a blank over it', () => {
    expect(buildPageResponses(schema, { order: ['A', 'B'] })).toEqual({});
    expect(buildPageResponses(schema, { order: ['A', 'B', 'D'] })).toEqual({});
    expect(buildPageResponses(schema, { order: 'A,B,C' })).toEqual({});
  });
});

describe('resolveResumePosition', () => {
  const fillable = (id: string) => ({ id, type: FieldType.TEXT_INPUT_FIELD });
  const withMode = (pageMode?: string): FormSchema =>
    ({
      pages: [
        { id: 'p1', fields: [fillable('a'), fillable('b')] },
        { id: 'p2', fields: [fillable('c')] },
      ],
      ...(pageMode ? { layout: { pageMode } } : {}),
    }) as unknown as FormSchema;

  it('classic: keeps a page id, maps a step key to its page, rejects unknown', () => {
    const classic = withMode(PageModeType.MULTIPAGE);
    expect(resolveResumePosition(classic, 'p2')).toBe('p2');
    expect(resolveResumePosition(classic, 'p2::c')).toBe('p2');
    expect(resolveResumePosition(classic, 'gone')).toBeUndefined();
    expect(resolveResumePosition(classic, null)).toBeUndefined();
  });

  it('a form with no layout is classic', () => {
    expect(resolveResumePosition(withMode(), 'p1::a')).toBe('p1');
  });

  it('cards: a page id becomes its first card, a step key is kept', () => {
    const cards = withMode(PageModeType.CARDS);
    expect(resolveResumePosition(cards, 'p2')).toBe('p2::c');
    expect(resolveResumePosition(cards, 'p1::b')).toBe('p1::b');
    expect(resolveResumePosition(cards, 'gone')).toBeUndefined();
  });
});

describe('classicEditSchema', () => {
  it('forces multipage on card forms without mutating the original', () => {
    const cards = { pages: [], layout: { pageMode: PageModeType.CARDS, theme: 'x' } } as unknown as FormSchema;
    const edit = classicEditSchema(cards);
    expect(edit.layout.pageMode).toBe(PageModeType.MULTIPAGE);
    expect(edit.layout.theme).toBe('x' as never);
    expect(cards.layout.pageMode).toBe(PageModeType.CARDS);
  });

  it('returns classic schemas untouched', () => {
    const classic = { pages: [], layout: { pageMode: PageModeType.MULTIPAGE } } as unknown as FormSchema;
    expect(classicEditSchema(classic)).toBe(classic);
  });
});
