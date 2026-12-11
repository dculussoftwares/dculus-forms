import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import type { FormField } from '@dculus/types';
import { useFormBuilderStore } from '../../../store/useFormBuilderStore';
import { flushPendingFieldEdits, isDeepEqual, prepareFieldSave } from '../../../hooks/useFieldEditor';
import { extractFieldData } from '../../../hooks/fieldDataExtractor';

/**
 * Writes an inline canvas edit through the settings panel's own save pipeline. The panel's pending
 * input is written first, so neither editor overwrites the other with stale values. Only the changed
 * keys reach the document. Returns the validation message key when the edit cannot be saved.
 */
export function saveInlineFieldEdit(
  pageId: string,
  fieldId: string,
  changes: Record<string, unknown>
): string | null {
  flushPendingFieldEdits();
  const field: FormField | undefined = useFormBuilderStore
    .getState()
    .pages.find((page) => page.id === pageId)
    ?.fields.find((candidate) => candidate.id === fieldId);
  if (!field) return null;

  const values = { ...extractFieldData(field), ...changes };
  const keys = Object.keys(changes);
  const result = prepareFieldSave(field.type, values, keys);
  if (result.updates) {
    useFormBuilderStore.getState().updateField(pageId, fieldId, result.updates);
    return null;
  }
  // A problem elsewhere on the field must not block this edit
  const own = result.issues.find((issue) => keys.includes(String(issue.path[0])));
  if (own) return own.message;
  useFormBuilderStore.getState().updateField(pageId, fieldId, changes);
  return null;
}

/** Where the caret belongs after `before` was changed (elsewhere) into `after`. */
export function shiftCaret(before: string, after: string, caret: number): number {
  const shortest = Math.min(before.length, after.length);
  let prefix = 0;
  while (prefix < shortest && before[prefix] === after[prefix]) prefix++;
  if (caret <= prefix) return caret;
  let suffix = 0;
  while (suffix < shortest - prefix && before[before.length - 1 - suffix] === after[after.length - 1 - suffix]) suffix++;
  if (caret >= before.length - suffix) return caret + after.length - before.length;
  return Math.min(caret, after.length);
}

/** The input of `container` the user is typing in, if any. */
const focusedIn = (container: HTMLElement | null | undefined): HTMLElement | null => {
  const active = container?.ownerDocument.activeElement as HTMLElement | null | undefined;
  return active && container!.contains(active) && active.matches('input, textarea, [contenteditable="true"]')
    ? active
    : null;
};

const isNative = (element: Element): element is HTMLInputElement | HTMLTextAreaElement =>
  element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement;

function readCaret(element: HTMLElement): { text: string; caret: number } | null {
  if (isNative(element)) return { text: element.value, caret: element.selectionStart ?? element.value.length };
  const selection = element.ownerDocument.getSelection();
  if (!selection || selection.rangeCount === 0 || !element.contains(selection.focusNode)) return null;
  const range = element.ownerDocument.createRange();
  range.selectNodeContents(element);
  range.setEnd(selection.focusNode!, selection.focusOffset);
  return { text: element.textContent ?? '', caret: range.toString().length };
}

function placeCaret(element: HTMLElement, caret: number): void {
  if (isNative(element)) {
    element.setSelectionRange(caret, caret);
    return;
  }
  const walker = element.ownerDocument.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  let left = caret;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const length = node.textContent?.length ?? 0;
    if (left <= length) {
      element.ownerDocument.getSelection()?.collapse(node, left);
      return;
    }
    left -= length;
  }
}

/**
 * Local copy of a document value for an inline input. Typing is never lost: an edit that cannot be
 * saved yet stays in the draft with its message. A change made elsewhere (a collaborator, the
 * settings panel) replaces the draft and keeps the caret where the user had it.
 *
 * `save` returns a message when the value cannot be saved. `containerRef` wraps the input.
 */
export function useInlineDraft<T>(
  documentValue: T,
  save: (value: T) => string | null,
  containerRef?: RefObject<HTMLElement | null>
) {
  const [draft, setDraft] = useState(documentValue);
  const [error, setError] = useState<string | null>(null);
  const seen = useRef(documentValue);
  const pendingCaret = useRef<{ text: string; caret: number } | null>(null);

  useEffect(() => {
    if (isDeepEqual(documentValue, seen.current)) return;
    seen.current = documentValue;
    const element = focusedIn(containerRef?.current);
    pendingCaret.current = element ? readCaret(element) : null;
    setDraft(documentValue);
    setError(null);
  }, [documentValue, containerRef]);

  useLayoutEffect(() => {
    const pending = pendingCaret.current;
    if (!pending) return;
    pendingCaret.current = null;
    const restore = () => {
      const element = focusedIn(containerRef?.current);
      if (!element) return;
      const text = isNative(element) ? element.value : element.textContent ?? '';
      placeCaret(element, shiftCaret(pending.text, text, pending.caret));
    };
    const element = focusedIn(containerRef?.current);
    if (element && isNative(element)) restore();
    // The rich question editor applies its value a tick later
    else setTimeout(restore, 0);
  }, [draft, containerRef]);

  /** `stored` is what the document will hold for this value (e.g. options without blank rows). */
  const change = (next: T, stored: T = next) => {
    setDraft(next);
    const message = save(next);
    setError(message);
    if (!message) seen.current = stored;
  };

  return { draft, error, change };
}
