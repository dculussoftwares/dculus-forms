import { useEffect, useRef, type RefObject } from 'react';
import { FieldType, normalizeRatingConfig, type FormField } from '@dculus/types';
import { useFormResponseStore } from '../../stores/useFormResponseStore';

/** docs/card-forms-strategy.md section 3.3 */
export const AUTO_ADVANCE_DELAY_MS = 450;
/** How long a pointer or hotkey interaction stays attributable to the value change it causes. */
const INTERACTION_WINDOW_MS = 1500;

type Source = 'pointer' | 'key' | 'hotkey';

const AUTO_ADVANCE_TYPES = new Set<string>([
  FieldType.RADIO_FIELD,
  FieldType.YES_NO_FIELD,
  FieldType.RATING_FIELD,
  FieldType.IMAGE_CHOICE_FIELD,
]);

const HOTKEY_TYPES = new Set<string>([...AUTO_ADVANCE_TYPES, FieldType.CHECKBOX_FIELD]);

const NON_TEXT_INPUT_TYPES = new Set(['radio', 'checkbox', 'button', 'submit', 'reset', 'range', 'color', 'file', 'image']);

/** True when the event comes from somewhere the respondent is typing or driving a popup. */
const isTypingTarget = (target: EventTarget | null): boolean => {
  if (!(target instanceof HTMLElement)) return false;
  if (target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return true;
  if (target instanceof HTMLInputElement) return !NON_TEXT_INPUT_TYPES.has(target.type);
  if (target.isContentEditable) return true;
  return !!target.closest('[role="combobox"], [role="listbox"], [role="textbox"], [role="searchbox"], [aria-expanded="true"]');
};

const isChecked = (element: HTMLElement): boolean =>
  element.getAttribute('aria-checked') === 'true' || element.getAttribute('data-state') === 'checked';

/**
 * Resolves the option button a hotkey stands for, or null when the key means nothing here:
 * A-Z pick the Nth option of radio / image choice / checkbox, Y and N pick yes/no,
 * 1-9 and 0 (ten) pick the rating value.
 */
const optionForKey = (field: FormField, container: HTMLElement, key: string): HTMLElement | null => {
  const options = Array.from(container.querySelectorAll<HTMLElement>('[role="radio"], [role="checkbox"]'));
  let index = -1;
  if (field.type === FieldType.YES_NO_FIELD) {
    const lower = key.toLowerCase();
    index = lower === 'y' ? 0 : lower === 'n' ? 1 : -1;
  } else if (field.type === FieldType.RATING_FIELD) {
    if (!/^[0-9]$/.test(key)) return null;
    const config = normalizeRatingConfig(field);
    // 0 means ten on a 1-10 scale, but zero on a scale that starts at 0 (NPS); there 10 has no key
    const value = key === '0' && config.minValue !== 0 ? 10 : Number(key);
    index = value - config.minValue;
    if (value > config.maxValue) index = -1;
  } else if (/^[a-zA-Z]$/.test(key)) {
    index = key.toLowerCase().charCodeAt(0) - 97;
  }
  const option = index >= 0 ? options[index] : undefined;
  return option && !(option as HTMLButtonElement).disabled ? option : null;
};

interface UseAutoAdvanceOptions {
  /** The card root: where interactions are observed. */
  rootRef: RefObject<HTMLElement | null>;
  /** The card's only question, or undefined for statement, grid and empty cards (no hotkeys, no auto-advance). */
  field: FormField | undefined;
  pageId: string | undefined;
  /** Changes with every card, so timers never outlive their card. */
  stepKey: string | undefined;
  isLast: boolean;
  /** The same navigation the OK button runs (validation, sweep and lock included). */
  advance: () => void | Promise<void>;
  /** Whether the current answer is valid, checked right before advancing. */
  isAnswerValid: () => boolean;
  /** Owner option `layout.cards.autoAdvance`; false keeps hotkeys but never advances on its own. Default true. */
  enabled?: boolean;
  /** True while a panel (the question list) is open: letter and digit hotkeys must not fire. */
  suspended?: boolean;
}

/**
 * Card-mode choice shortcuts: hotkeys on the active card, and auto-advance after a
 * single-answer choice (docs/card-forms-strategy.md section 3.3).
 *
 * Input modality: capture-phase listeners (card root for pointer, document for keys) remember how the last
 * interaction happened (pointerdown/click = pointer, a plain keydown = key, a hotkey = hotkey).
 * A value change in the response store only schedules the advance when it follows a
 * pointer or hotkey interaction. Arrow-key selection (WCAG 3.2.2), restored drafts, prefill
 * and logic seeding have no such interaction, so they never advance. Hotkeys select by clicking
 * the option, so they run through the same react-hook-form onChange as a pointer click.
 */
export const useAutoAdvance = ({ rootRef, field, pageId, stepKey, isLast, advance, isAnswerValid, enabled = true, suspended = false }: UseAutoAdvanceOptions): void => {
  const suspendedRef = useRef(suspended);
  suspendedRef.current = suspended;
  const advanceRef = useRef(advance);
  advanceRef.current = advance;
  const validRef = useRef(isAnswerValid);
  validRef.current = isAnswerValid;
  const interaction = useRef<{ source: Source; at: number } | null>(null);

  const fieldId = field?.id;
  const fieldType = field?.type;
  const multiple = !!(field as { multiple?: boolean } | undefined)?.multiple;
  const autoAdvances = enabled && !!fieldType && AUTO_ADVANCE_TYPES.has(fieldType) && !(fieldType === FieldType.IMAGE_CHOICE_FIELD && multiple);

  // Modality tracking and hotkeys
  useEffect(() => {
    const root = rootRef.current;
    if (!root || !field || !fieldType) return;
    const hotkeys = HOTKEY_TYPES.has(fieldType);
    const record = (source: Source) => {
      interaction.current = { source, at: Date.now() };
    };

    const onPointerDown = () => record('pointer');
    // A long press can outlast the window; a click that follows a pointerdown is still a pointer click
    const onClick = () => {
      if (interaction.current?.source === 'pointer') record('pointer');
    };
    // Only keys meant for this card: focus inside it, or nowhere in particular (a fresh card
    // never takes focus). Keys aimed at the host page, a popover or another renderer are left alone.
    const isForCard = (target: EventTarget | null) =>
      target === document.body || target === document.documentElement || (target instanceof Node && root.contains(target));
    const onKeyDown = (event: KeyboardEvent) => {
      if (!isForCard(event.target) || suspendedRef.current) return;
      if (hotkeys && !event.defaultPrevented && !event.isComposing && !event.repeat && !isTypingTarget(event.target)) {
        if (!(event.ctrlKey || event.metaKey || event.altKey || event.shiftKey)) {
          const container = Array.from(root.querySelectorAll<HTMLElement>('[data-field-id]')).find(
            (candidate) => candidate.dataset.fieldId === field.id
          );
          const option = container ? optionForKey(field, container, event.key) : null;
          if (option) {
            event.preventDefault();
            // Toggles (checkbox, multi-select image choice) flip; a single-answer option that is
            // already picked stays picked (clicking it again would clear it)
            if (option.getAttribute('role') === 'checkbox' || !isChecked(option)) {
              record('hotkey');
              option.click();
            }
            return;
          }
        }
      }
      record('key');
    };

    root.addEventListener('pointerdown', onPointerDown, true);
    root.addEventListener('click', onClick, true);
    // On the document: with nothing focused (a fresh card never takes focus) the event targets <body>
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      root.removeEventListener('pointerdown', onPointerDown, true);
      root.removeEventListener('click', onClick, true);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [rootRef, field, fieldType, stepKey]);

  // Auto-advance: react to the answer changing right after a pointer click or hotkey
  useEffect(() => {
    if (!autoAdvances || isLast || !pageId || !fieldId) return;
    const read = () => useFormResponseStore.getState().responses[pageId]?.[fieldId];
    const serialize = (value: unknown) => JSON.stringify(value ?? null);
    let previous = serialize(read());
    let timer: ReturnType<typeof setTimeout> | undefined;
    const cancel = () => {
      if (timer !== undefined) clearTimeout(timer);
      timer = undefined;
    };

    const unsubscribe = useFormResponseStore.subscribe((state) => {
      const value = state.responses[pageId]?.[fieldId];
      const serialized = serialize(value);
      if (serialized === previous) return;
      previous = serialized;
      // A new change always cancels the pending advance
      cancel();
      const last = interaction.current;
      interaction.current = null;
      const answered = !(value === undefined || value === null || value === '' || (Array.isArray(value) && value.length === 0));
      if (!answered || !last || last.source === 'key' || Date.now() - last.at > INTERACTION_WINDOW_MS) return;
      timer = setTimeout(() => {
        timer = undefined;
        if (suspendedRef.current || serialize(read()) !== previous || !validRef.current()) return;
        void advanceRef.current();
      }, AUTO_ADVANCE_DELAY_MS);
    });

    return () => {
      unsubscribe();
      cancel();
    };
    // Re-subscribing when a panel opens drops a pending advance; closing it does not replay one
  }, [autoAdvances, isLast, pageId, fieldId, stepKey, suspended]);
};
