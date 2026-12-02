import { describe, it, expect } from 'vitest';
import { FieldType, type FormPage } from '@dculus/types';
import { normalizeUrlAnswers } from './normalizeUrlAnswers';

const pages = [
  { id: 'p1', title: 'One', order: 0, fields: [{ id: 'site', type: FieldType.URL_FIELD }, { id: 'name', type: FieldType.TEXT_INPUT_FIELD }] },
  { id: 'p2', title: 'Two', order: 1, fields: [{ id: 'blog', type: FieldType.URL_FIELD }] },
] as unknown as FormPage[];

describe('normalizeUrlAnswers', () => {
  it('completes a scheme-less URL in both the page-grouped and the flat answers', () => {
    const { byPage, flat } = normalizeUrlAnswers(pages, {
      p1: { site: 'example.com', name: 'example.com' },
      p2: { blog: 'https://blog.example.com' },
    });
    // onFormComplete keeps its per-page shape
    expect(byPage).toEqual({
      p1: { site: 'https://example.com', name: 'example.com' },
      p2: { blog: 'https://blog.example.com' },
    });
    expect(flat).toEqual({ site: 'https://example.com', name: 'example.com', blog: 'https://blog.example.com' });
  });

  it('leaves an unparseable URL answer as typed for validation to reject', () => {
    const { byPage } = normalizeUrlAnswers(pages, { p1: { site: 'not a url' } });
    expect(byPage.p1.site).toBe('not a url');
  });
});
