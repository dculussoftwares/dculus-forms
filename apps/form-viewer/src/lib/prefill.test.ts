import { describe, it, expect, beforeEach, vi } from 'vitest';

// @dculus/ui pulls in a dependency that reads window.matchMedia on import.
vi.hoisted(() => {
  window.matchMedia ??= ((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => undefined,
    removeListener: () => undefined,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
});

import { useFormResponseStore } from '@dculus/ui';
import { deserializeFormSchema, FieldType } from '@dculus/types';
import { mergePrefillWithDraft, readViewerPrefill, seedPrefillIntoStore } from './prefill';

const field = (id: string, type: FieldType, extra: Record<string, unknown> = {}) => ({
  id,
  type,
  label: id,
  defaultValue: '',
  prefix: '',
  hint: '',
  placeholder: '',
  validation: { required: false },
  ...extra,
});

const schema = deserializeFormSchema({
  pages: [
    {
      id: 'p1',
      title: 'Page 1',
      order: 0,
      fields: [
        field('source', FieldType.HIDDEN_FIELD, { paramName: 'utm_source', defaultValue: 'direct' }),
        field('name', FieldType.TEXT_INPUT_FIELD),
        field('city', FieldType.TEXT_INPUT_FIELD, { defaultValue: 'Chennai' }),
      ],
    },
    {
      id: 'p2',
      title: 'Page 2',
      order: 1,
      fields: [
        field('plan', FieldType.RADIO_FIELD, { options: ['Basic', 'Pro'] }),
        field('score', FieldType.RATING_FIELD, { maxValue: 5 }),
      ],
    },
  ],
  layout: {},
  isShuffleEnabled: false,
});

describe('readViewerPrefill', () => {
  it('splits the link into answers, pinned hidden values and a baseline', () => {
    const prefill = readViewerPrefill(schema, '?utm_source=mail&name=Ada&plan=pro&score=9');
    expect(prefill.answers).toEqual({ name: 'Ada', plan: 'Pro', score: 9 });
    expect(prefill.hiddenFromUrl).toEqual({ source: 'mail' });
    // The rating is outside 1..5, so it is dropped exactly as a stale draft answer would be
    expect(prefill.baseline).toEqual({ source: 'mail', name: 'Ada', plan: 'Pro' });
  });

  it('falls back to the hidden field default without a link value', () => {
    expect(readViewerPrefill(schema, '').baseline).toEqual({ source: 'direct' });
  });
});

describe('seedPrefillIntoStore', () => {
  beforeEach(() => useFormResponseStore.getState().clearAllResponses());

  it('fills each page, keeping typed answers but always applying linked hidden values', () => {
    const store = useFormResponseStore.getState();
    store.setPageResponses('p1', { name: 'Typed', source: 'old' });
    seedPrefillIntoStore(schema, readViewerPrefill(schema, '?utm_source=mail&name=Ada&plan=Basic'));
    expect(store.getPageResponses('p1')).toEqual({ name: 'Typed', source: 'mail' });
    expect(store.getPageResponses('p2')).toEqual({ plan: 'Basic' });
  });
});

describe('seededDefaults', () => {
  it('lists the field defaults the renderer seeds on mount', () => {
    expect(readViewerPrefill(schema, '').seededDefaults).toEqual({ source: 'direct', city: 'Chennai' });
  });
});

describe('mergePrefillWithDraft', () => {
  const prefill = readViewerPrefill(schema, '?utm_source=mail&name=Ada&plan=Pro');

  it('uses the link values when there is no draft', () => {
    expect(mergePrefillWithDraft(prefill, null)).toEqual({ name: 'Ada', plan: 'Pro', source: 'mail' });
  });

  it('lets a draft replace visible link values, so a cleared answer stays cleared', () => {
    expect(mergePrefillWithDraft(prefill, { plan: 'Basic' })).toEqual({ plan: 'Basic', source: 'mail' });
  });

  it('keeps answers carried over from the screen, so a cleared link value stays cleared', () => {
    expect(mergePrefillWithDraft(prefill, null, { plan: 'Pro' }, true)).toEqual({ plan: 'Pro', source: 'mail' });
  });

  it('keeps the hidden fallback when neither the draft nor the link names it', () => {
    expect(mergePrefillWithDraft(readViewerPrefill(schema, ''), {})).toEqual({ source: 'direct' });
  });
});
