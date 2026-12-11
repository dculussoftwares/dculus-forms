/**
 * Card-mode groundwork (docs/card-forms-strategy.md D3): `scopeFieldIds` makes
 * SinglePageForm write with merge semantics so several "virtual pages" of one
 * real page can share its store bucket. Without it, replace semantics stay.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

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

import React from 'react';
import { render, act, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { type FormPage, TextInputField, TextFieldValidation } from '@dculus/types';
import { SinglePageForm, useFormResponseStore } from '@dculus/ui';

type FormHandle = NonNullable<NonNullable<React.ComponentProps<typeof SinglePageForm>['formRef']>['current']>;

const mk = (id: string, label: string) =>
  new TextInputField(id, label, '', '', '', '', new TextFieldValidation(false));

const fieldA = mk('f-a', 'Alpha');
const fieldB = mk('f-b', 'Beta');
const page: FormPage = { id: 'page-1', title: 'P', order: 0, fields: [fieldA, fieldB] };
const virtual = (f: typeof fieldA): FormPage => ({ ...page, fields: [f] });
const bucket = () => useFormResponseStore.getState().getPageResponses('page-1');

describe('SinglePageForm scopeFieldIds', () => {
  beforeEach(() => useFormResponseStore.getState().clearAllResponses());

  it('keeps both answers when two virtual pages of one page submit in sequence', async () => {
    const user = userEvent.setup();
    const ref1 = React.createRef<FormHandle>();
    const first = render(
      <SinglePageForm page={virtual(fieldA)} scopeFieldIds={['f-a']} onSubmit={vi.fn()} formRef={ref1} />
    );
    await user.type(screen.getByRole('textbox'), 'one');
    await act(async () => {
      await ref1.current!.submit();
    });
    first.unmount();
    expect(bucket()).toEqual({ 'f-a': 'one' });

    const ref2 = React.createRef<FormHandle>();
    render(<SinglePageForm page={virtual(fieldB)} scopeFieldIds={['f-b']} onSubmit={vi.fn()} formRef={ref2} />);
    await user.type(screen.getByRole('textbox'), 'two');
    await act(async () => {
      await ref2.current!.submit();
    });
    expect(bucket()).toEqual({ 'f-a': 'one', 'f-b': 'two' });
  });

  it('typing keeps focus and value (no reset loop) while other fields exist in the bucket', async () => {
    useFormResponseStore.getState().setPageResponses('page-1', { 'f-a': 'kept' });
    const user = userEvent.setup();
    render(<SinglePageForm page={virtual(fieldB)} scopeFieldIds={['f-b']} onSubmit={vi.fn()} />);
    const input = screen.getByRole('textbox') as HTMLInputElement;
    await user.type(input, 'hello world');
    expect(input).toHaveFocus();
    expect(input.value).toBe('hello world');
    expect(bucket()).toEqual({ 'f-a': 'kept', 'f-b': 'hello world' });
  });

  it('prefills from the scoped keys of an existing bucket', () => {
    useFormResponseStore.getState().setPageResponses('page-1', { 'f-a': 'A!', 'f-b': 'B!' });
    render(<SinglePageForm page={virtual(fieldB)} scopeFieldIds={['f-b']} onSubmit={vi.fn()} />);
    expect((screen.getByRole('textbox') as HTMLInputElement).value).toBe('B!');
  });

  it('without scopeFieldIds a submit still replaces the whole bucket (pinned)', async () => {
    useFormResponseStore.getState().setPageResponses('page-1', { 'f-a': 'old' });
    const user = userEvent.setup();
    const ref = React.createRef<FormHandle>();
    render(<SinglePageForm page={virtual(fieldB)} onSubmit={vi.fn()} formRef={ref} />);
    await user.type(screen.getByRole('textbox'), 'two');
    await act(async () => {
      await ref.current!.submit();
    });
    expect(bucket()).toEqual({ 'f-b': 'two' });
  });
});
