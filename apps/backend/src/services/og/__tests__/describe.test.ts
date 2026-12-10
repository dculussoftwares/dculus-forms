import { describe, it, expect } from 'vitest';
import { describeSchema, introFromHtml } from '../describe.js';

const schema = (fields: any[], layout: Record<string, unknown> = {}, pages = 1) => ({
  pages: Array.from({ length: pages }, (_, i) => ({ id: `p${i}`, title: 'Page', fields: i === 0 ? fields : [] })),
  layout: { code: 'L5', content: '<h1>Get <em>in</em> touch</h1><p>We reply &amp; fast.</p>', ...layout },
});

describe('introFromHtml', () => {
  it('takes the first heading and paragraph as plain text', () => {
    expect(introFromHtml('<h1><strong>Hello</strong> there</h1><p>One <b>two</b></p><p>three</p>')).toEqual({
      headline: 'Hello there',
      intro: 'One two',
    });
  });

  it('decodes entities once, without double unescaping', () => {
    expect(introFromHtml('<h1>A &amp;lt;b&amp;gt; &lt;tag&gt;</h1>').headline).toBe('A &lt;b&gt; <tag>');
  });

  it('handles empty and non-string content', () => {
    expect(introFromHtml('')).toEqual({});
    expect(introFromHtml(undefined)).toEqual({});
  });
});

describe('describeSchema', () => {
  it('lists answerable fields only, in order, and counts them', () => {
    const s = describeSchema(
      schema(
        [
          { id: 'g', type: 'grid_field' },
          { id: 'a', type: 'text_input_field', label: 'First name', validation: { required: true }, gridId: 'g' },
          { id: 'b', type: 'rich_text_field', content: '<p>hi</p>' },
          { id: 'c', type: 'radio_field', label: 'Topic', options: ['A', '', 'B'] },
          { id: 'd', type: 'email_field', label: 'Old', deleted: true },
          { id: 'e', type: 'text_area_field', label: '  ' },
        ],
        {},
        3
      )
    );
    expect(s.fields.map((f) => f.label)).toEqual(['First name', 'Topic']);
    expect(s.fields[0]).toMatchObject({ kind: 'text', required: true, gridId: 'g' });
    expect(s.fields[1].options).toEqual(['A', 'B']);
    expect(s.questionCount).toBe(2);
    expect(s.pageCount).toBe(3);
    expect(s.headline).toBe('Get in touch');
    expect(s.intro).toBe('We reply & fast.');
    expect(s.minutes).toBe(1);
  });

  it('counts questions whose labels contain only a recalled answer', () => {
    const s = describeSchema(
      schema([{ id: 'name', type: 'text_input_field', label: 'Name' }, { id: 'greeting', type: 'text_input_field', label: '{{name}}' }])
    );

    expect(s.questionCount).toBe(2);
    expect(s.fields.map((field) => field.label)).toEqual(['Name']);
  });

  it('reads layout presentation and ignores white or malformed tints', () => {
    expect(describeSchema(schema([], { backgroundDominantColor: '#a1b2c3', theme: 'DARK' }))).toMatchObject({
      tint: '#a1b2c3',
      dark: true,
      layoutCode: 'L5',
    });
    expect(describeSchema(schema([], { customBackGroundColor: '#ffffff', backgroundDominantColor: 'red' })).tint).toBeUndefined();
  });

  it('reads a valid brand colour from layout.tokens and ignores bad values', () => {
    expect(describeSchema(schema([], { tokens: { version: 1, primaryColor: '#2563EB' } })).brand).toBe('#2563eb');
    expect(describeSchema(schema([], { tokens: { version: 1, primaryColor: 'blue' } })).brand).toBeUndefined();
    expect(describeSchema(schema([])).brand).toBeUndefined();
  });

  it('survives an empty or broken schema', () => {
    expect(describeSchema(null)).toMatchObject({ fields: [], questionCount: 0, pageCount: 0, layoutCode: 'L1' });
  });
});

describe('introFromHtml with answer pills', () => {
  const pill = (id: string) =>
    `<span data-lexical-beautiful-mention="true" data-lexical-beautiful-mention-trigger="@" data-lexical-beautiful-mention-value="${id}">@${id}</span>`;

  it('treats text made only of pills as empty', () => {
    expect(introFromHtml(`<p>${pill('fName')} ${pill('fCity')}</p>`).intro).toBeUndefined();
  });

  it('leaves single spaces where a pill was removed', () => {
    expect(introFromHtml(`<p>Hello ${pill('fName')} and welcome</p>`).intro).toBe('Hello and welcome');
  });
});

describe('yes/no fields on share images', () => {
  it('draws the two buttons, with custom labels when set', () => {
    const s = describeSchema(
      schema([
        { id: 'a', type: 'yes_no_field', label: 'Agree?' },
        { id: 'b', type: 'yes_no_field', label: 'Coming?', yesLabel: 'Count me in', noLabel: '  ' },
      ])
    );
    expect(s.fields[0]).toMatchObject({ kind: 'choice', options: ['Yes', 'No'] });
    expect(s.fields[1].options).toEqual(['Count me in', 'No']);
  });
});

describe('signature and matrix fields on share images', () => {
  it('draws a signature as a signing pad and a matrix as its scale points', () => {
    const s = describeSchema(
      schema([
        { id: 'a', type: 'signature_field', label: 'Sign here' },
        {
          id: 'b',
          type: 'matrix_field',
          label: 'Rate us',
          rows: [{ id: 'r1', label: 'Service' }],
          columns: [{ id: 'c1', label: 'Poor' }, { id: 'c2', label: 'Great' }],
        },
        { id: 'c', type: 'matrix_field', label: 'Broken', columns: 'nope' },
      ])
    );
    expect(s.fields[0]).toMatchObject({ kind: 'signature' });
    expect(s.fields[1]).toMatchObject({ kind: 'choice', options: ['Poor', 'Great'] });
    expect(s.fields[2].options).toEqual([]);
    expect(s.questionCount).toBe(3);
  });
});

describe('address and ranking fields on share images', () => {
  it('draws an address as text and a ranking as its list of options', () => {
    const s = describeSchema(
      schema([
        { id: 'a', type: 'address_field', label: 'Where do you live?' },
        { id: 'r', type: 'ranking_field', label: 'Rank these', options: ['Speed', ' ', 'Price'] },
      ])
    );
    expect(s.fields[0]).toMatchObject({ kind: 'text' });
    expect(s.fields[1]).toMatchObject({ kind: 'choice', options: ['Speed', 'Price'] });
  });
});
