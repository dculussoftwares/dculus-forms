/** The drag preview has no form schema, so it can't name a quoted field. */
import { describe, it, expect, vi } from 'vitest';

// @dculus/ui reads matchMedia at import time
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

import { render } from '@testing-library/react';
import { RichTextFormField } from '@dculus/types';
// Resolves to dist/, so build @dculus/ui first. Importing this component's source pulls the whole
// ui source tree into this app's stricter type-check, which breaks its build
import { FieldDragPreview } from '@dculus/ui';

const pill =
  '<span data-lexical-beautiful-mention="true" data-lexical-beautiful-mention-trigger="@" data-lexical-beautiful-mention-value="fName">@fName</span>';

/** The card's title line; the line under it always names the field type. */
const preview = (html: string) =>
  render(<FieldDragPreview field={new RichTextFormField('r1', html)} />).container.querySelector('.truncate')
    ?.textContent;

describe('FieldDragPreview for rich text', () => {
  it('falls back to "Rich Text" when the content is only a quote', () => {
    expect(preview(`<p>${pill}</p>`)).toBe('Rich Text');
  });

  it('keeps the text around a quote without leaking the field id', () => {
    const text = preview(`<p><span>Welcome </span>${pill}</p>`);
    expect(text).toBe('Welcome');
  });
});
