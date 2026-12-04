/**
 * Editing a response: the existing answers are loaded into the store before the
 * pages mount, so every field opens with its saved value, also under StrictMode
 * (which renders twice and would repeat any write made during render).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

// jsdom lacks these; @dculus/ui reads matchMedia at import time and Radix needs ResizeObserver.
vi.hoisted(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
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

import { StrictMode } from 'react';
import { render, screen } from '@testing-library/react';
import { type FormLayout, type FormPage, TextInputField, TextFieldValidation } from '@dculus/types';
import { RendererMode } from '@dculus/utils';
import { FormRenderer, useFormResponseStore } from '@dculus/ui';

const optional = () => new TextFieldValidation(false);

const pages: FormPage[] = [
  {
    id: 'p1',
    title: 'One',
    order: 0,
    fields: [new TextInputField('name', 'Name', '', '', '', '', optional())],
  },
  {
    id: 'p2',
    title: 'Two',
    order: 1,
    fields: [new TextInputField('city', 'City', '', '', '', '', optional())],
  },
];

const layout = { theme: 'light', spacing: 'normal', code: 'L4' } as unknown as FormLayout;

const renderEdit = (data: Record<string, unknown>) =>
  render(
    <StrictMode>
      <FormRenderer
        formSchema={{ pages, layout, isShuffleEnabled: false }}
        formId="f1"
        responseId="r1"
        mode={RendererMode.EDIT}
        existingResponseData={data}
        screenOverride="pages"
      />
    </StrictMode>
  );

describe('editing a response', () => {
  beforeEach(() => {
    useFormResponseStore.getState().clearAllResponses();
  });

  it('opens the fields with the saved answers', () => {
    renderEdit({ name: 'Ada', city: 'London' });
    expect(screen.getByLabelText('Name')).toHaveValue('Ada');
  });

  it('files each answer under the page of its field', () => {
    renderEdit({ name: 'Ada', city: 'London' });
    const store = useFormResponseStore.getState();
    expect(store.getPageResponses('p1')).toEqual({ name: 'Ada' });
    expect(store.getPageResponses('p2')).toEqual({ city: 'London' });
  });

  it('replaces whatever the store held before', () => {
    useFormResponseStore.getState().setPageResponses('p1', { name: 'Stale', other: 'x' });
    renderEdit({ name: 'Ada' });
    expect(useFormResponseStore.getState().getPageResponses('p1')).toEqual({ name: 'Ada' });
  });

  // The guard itself is proven in packages/ui groupAnswersByPage.test.ts: here the page's
  // form replaces the store copy with its registered fields on mount, which hides the key.
  it('ignores answers keyed by prototype names', () => {
    renderEdit(JSON.parse('{"name":"Ada","__proto__":{"polluted":true}}'));
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(useFormResponseStore.getState().getPageResponses('p1')).toEqual({ name: 'Ada' });
  });
});
