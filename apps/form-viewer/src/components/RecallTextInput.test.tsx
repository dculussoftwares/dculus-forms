/**
 * The real recall editor (form-app tests swap it for a plain input): stored
 * tokens render as pills, and undo can't reach past a value changed elsewhere.
 * (jsdom doesn't move focus with the selection, so focus is not covered here.)
 */
import { describe, it, expect, vi } from 'vitest';

// jsdom lacks these; @dculus/ui reads matchMedia at import time and Radix needs ResizeObserver.
vi.hoisted(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  // The picker measures the caret to position itself
  Range.prototype.getBoundingClientRect ??= () => new DOMRect();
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

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
// The source, not @dculus/ui: that resolves to dist/, which can be older than the code under test
import { RecallTextInput } from '../../../../packages/ui/src/rich-text-editor/RecallTextInput';

const options = [{ fieldId: 'fName', label: 'Full name' }];
const describePill = () => ({ label: 'Full name' });

const input = (value: string, onChange: (value: string) => void = () => undefined) => (
  <RecallTextInput
    value={value}
    onChange={onChange}
    options={options}
    describe={describePill}
    insertLabel="Insert answer"
    data-testid="recall"
  />
);

interface EditorHandle {
  getEditorState: () => { toJSON: () => unknown };
  parseEditorState: (json: string) => unknown;
  setEditorState: (state: unknown) => void;
}

/** A user edit, made on the editor itself (jsdom can't type into contenteditable). */
const retype = async (from: string, to: string) => {
  const editor = (screen.getByTestId('recall') as HTMLElement & { __lexicalEditor: EditorHandle }).__lexicalEditor;
  const next = JSON.stringify(editor.getEditorState().toJSON()).replace(from, to);
  await act(async () => editor.setEditorState(editor.parseEditorState(next)));
};

describe('RecallTextInput', () => {
  it('shows a stored token as a pill', async () => {
    render(input('Thanks {{fName}}!'));

    await waitFor(() => expect(screen.getByTestId('recall').textContent).toBe('Thanks Full name!'));
    expect(screen.getByTestId('recall').querySelector('[data-recall-field-id="fName"]')).not.toBeNull();
  });

  it('keeps the token in the value after an edit', async () => {
    const onChange = vi.fn();
    render(input('Thanks {{fName}}', onChange));

    await waitFor(() => expect(screen.getByTestId('recall').textContent).toBe('Thanks Full name'));
    await retype('Thanks ', 'Cheers ');

    await waitFor(() => expect(onChange).toHaveBeenLastCalledWith('Cheers {{fName}}'));
  });

  it('cannot undo back to the text it showed before an outside change', async () => {
    const onChange = vi.fn();
    const view = render(input('First field', onChange));
    await retype('First field', 'First field edited');

    await act(async () => view.rerender(input('Second field', onChange)));
    onChange.mockClear();
    await act(async () => {
      fireEvent.keyDown(screen.getByTestId('recall'), { key: 'z', code: 'KeyZ', keyCode: 90, ctrlKey: true });
    });

    expect(screen.getByTestId('recall').textContent).toBe('Second field');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('keeps a compact insert button labelled for screen readers', () => {
    render(
      <RecallTextInput
        value=""
        onChange={() => undefined}
        options={options}
        describe={describePill}
        insertLabel="Insert answer"
        compactInsert
      />
    );
    expect(screen.getByRole('button', { name: 'Insert answer' }).textContent).toBe('@');
  });

  it('offers every quotable field, not just the first five', async () => {
    const many = Array.from({ length: 8 }, (_, i) => ({ fieldId: `f${i}`, label: `Question ${i + 1}` }));
    render(
      <RecallTextInput
        value=""
        onChange={() => undefined}
        options={many}
        describe={describePill}
        insertLabel="Insert answer"
        data-testid="recall"
      />
    );

    // The picker only lists items while the editor is focused, which jsdom never reports itself
    await act(async () => {
      fireEvent.focus(screen.getByTestId('recall'));
      fireEvent.click(screen.getByRole('button', { name: /Insert answer/ }));
    });

    await waitFor(() => expect(screen.getAllByRole('menuitem')).toHaveLength(8));
  });

  describe('with nothing to quote', () => {
    const hint = 'Add a question before this one to quote its answer.';
    const empty = (
      <RecallTextInput
        value=""
        onChange={() => undefined}
        options={[]}
        describe={describePill}
        insertLabel="Insert answer"
        insertUnavailableHint={hint}
        data-testid="recall"
      />
    );

    it('keeps the button visible, inactive and described for screen readers', () => {
      render(empty);
      const button = screen.getByRole('button', { name: /Insert answer/ });

      // aria-disabled, not disabled: the explanation must stay reachable by keyboard
      expect(button.getAttribute('aria-disabled')).toBe('true');
      expect(button.hasAttribute('disabled')).toBe(false);
      expect(document.getElementById(button.getAttribute('aria-describedby')!)?.textContent).toBe(hint);
    });

    it('shows the explanation on click without changing the text', async () => {
      render(empty);

      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: /Insert answer/ }));
      });

      expect((await screen.findByRole('tooltip')).textContent).toBe(hint);
      expect(screen.getByTestId('recall').textContent).toBe('');
    });
  });

  describe.each([
    ['active', options],
    ['inactive', []],
  ])('blur with the %s insert button', (_state, quotable) => {
    const renderInline = (onBlur: () => void) =>
      render(
        <>
          <RecallTextInput
            value="Title"
            onChange={() => undefined}
            options={quotable}
            describe={describePill}
            insertLabel="Insert answer"
            insertUnavailableHint="Nothing to quote yet."
            onBlur={onBlur}
            data-testid="recall"
          />
          <button type="button">Elsewhere</button>
        </>
      );

    it('does not count moving to the button as leaving the input', async () => {
      const onBlur = vi.fn();
      renderInline(onBlur);
      const editor = screen.getByTestId('recall');
      const insert = screen.getByRole('button', { name: /Insert answer/ });

      await act(async () => {
        editor.focus();
      });
      await act(async () => {
        insert.focus();
      });

      expect(onBlur).not.toHaveBeenCalled();
    });

    it('reports leaving once focus moves outside, from the button too', async () => {
      const onBlur = vi.fn();
      renderInline(onBlur);

      await act(async () => {
        screen.getByTestId('recall').focus();
      });
      await act(async () => {
        screen.getByRole('button', { name: /Insert answer/ }).focus();
      });
      await act(async () => {
        screen.getByRole('button', { name: 'Elsewhere' }).focus();
      });

      expect(onBlur).toHaveBeenCalledTimes(1);
    });
  });
});
