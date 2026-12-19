import React from 'react';
import { cn } from '@dculus/utils';
import { Checkbox } from '../checkbox';
import type { ResolvedFormTheme } from '../layouts/shared/tokens';

/**
 * Pieces of page navigation shared by the classic PageRenderer and the card
 * renderer, so the two cannot drift (docs/card-forms-strategy.md D2).
 */

/** Input types where Enter means "I'm done with this answer" rather than toggling or picking. */
const ENTER_ADVANCES_INPUT_TYPES = new Set([
  'text', 'email', 'number', 'tel', 'url', 'search', 'password', 'date', 'time', 'datetime-local', 'month', 'week',
]);

/**
 * Whether Enter pressed on `target` should move to the next page. Only plain
 * single-line text boxes qualify: textareas keep newlines, and buttons,
 * checkboxes, radios and comboboxes (country pickers, autocompletes) keep
 * their own Enter behaviour.
 */
export const enterAdvancesFrom = (target: EventTarget | null): target is HTMLInputElement => {
  if (!(target instanceof HTMLInputElement)) return false;
  if (!ENTER_ADVANCES_INPUT_TYPES.has(target.type)) return false;
  if (target.getAttribute('role') === 'combobox' || target.getAttribute('aria-expanded') === 'true') return false;
  return !target.closest('[cmdk-root], [role="listbox"], [role="dialog"]');
};

/**
 * Brings the top of `element` into view after a page change, inside whichever
 * container actually scrolls (each layout has its own pane). It only ever
 * scrolls up: a page that already starts on screen stays put, so layouts with
 * a hero above the questions don't jump.
 */
export const revealTopOf = (element: HTMLElement) => {
  const GAP = 16;
  for (let node = element.parentElement; node; node = node.parentElement) {
    const { overflowY } = window.getComputedStyle(node);
    if ((overflowY === 'auto' || overflowY === 'scroll') && node.scrollHeight > node.clientHeight) {
      const above = element.getBoundingClientRect().top - node.getBoundingClientRect().top;
      if (above < 0) node.scrollTop = Math.max(0, node.scrollTop + above - GAP);
      return;
    }
  }
  const above = element.getBoundingClientRect().top;
  if (above < 0) window.scrollTo({ top: Math.max(0, window.scrollY + above - GAP) });
};

/** Controls a respondent can tab to: skips disabled ones, roving-tabindex siblings and hidden mirror inputs. */
export const FOCUSABLE_SELECTOR = ['input:not([type="hidden"])', 'textarea', 'select', 'button', '[tabindex]']
  .map((selector) => `${selector}:not([disabled]):not([tabindex="-1"]):not([aria-hidden="true"])`)
  .join(', ');

/** Moves focus to a field's first control and centres it, for the error summary's links. */
export const focusField = (root: HTMLElement | null, fieldId: string) => {
  const escaped = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(fieldId) : fieldId.replace(/["\\]/g, '\\$&');
  const container = root?.querySelector<HTMLElement>(`[data-field-id="${escaped}"]`);
  if (!container) return;
  container.scrollIntoView?.({ block: 'center' });
  container.querySelector<HTMLElement>(FOCUSABLE_SELECTOR)?.focus({ preventScroll: true });
};


export const CTA_BUTTON_CLASS =
  'flex items-center gap-2.5 px-8 py-3.5 text-sm font-semibold text-primary-foreground bg-primary hover:bg-primary/90 rounded-full shadow-md hover:shadow-lg transition-all duration-200 active:scale-[0.98] disabled:opacity-60 disabled:cursor-not-allowed';

export const NAV_FOOTER_CLASS =
  'sticky bottom-0 left-0 right-0 bg-white/95 dark:bg-gray-900/95 backdrop-blur-sm border-t border-gray-100 dark:border-gray-800 mt-4 sm:mt-10 z-10';

export const PROGRESS_CLASS = 'h-full bg-primary transition-all duration-500 ease-out rounded-full';

export const themedProgressClass = (theme: ResolvedFormTheme) =>
  theme.hasPrimary ? cn(PROGRESS_CLASS, 'bg-[var(--df-primary)]') : PROGRESS_CLASS;

/** "Send me a copy of my responses" consent, shown on the last step when the owner lets respondents choose. */
export const SendCopyCheckbox: React.FC<{ checked: boolean; onChange: (checked: boolean) => void }> = ({
  checked,
  onChange,
}) => (
    <div className="flex items-start space-x-2 mt-4 sm:mt-6">
      <Checkbox
        id="send-response-copy"
        data-testid="send-response-copy-checkbox"
        checked={checked}
        onCheckedChange={(next) => onChange(Boolean(next))}
      />
      <label
        htmlFor="send-response-copy"
        className="text-sm text-gray-600 dark:text-gray-400 cursor-pointer"
      >
        Send me a copy of my responses
      </label>
    </div>
);

/** A failed submit, shown right above the button that was just pressed. */
export const SubmitErrorAlert: React.FC<{ message: string; onDismiss?: () => void }> = ({ message, onDismiss }) => (
    <div
      className="mt-4 sm:mt-6 flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 p-4 dark:border-red-800 dark:bg-red-900/20"
      role="alert"
      data-testid="viewer-submit-error"
    >
      <svg className="h-5 w-5 flex-shrink-0 text-red-500" aria-hidden="true" viewBox="0 0 20 20" fill="currentColor">
        <path
          fillRule="evenodd"
          d="M10 18a8 8 0 100-16 8 8 0 000 16zM8.707 7.293a1 1 0 00-1.414 1.414L8.586 10l-1.293 1.293a1 1 0 101.414 1.414L10 11.414l1.293 1.293a1 1 0 001.414-1.414L11.414 10l1.293-1.293a1 1 0 00-1.414-1.414L10 8.586 8.707 7.293z"
          clipRule="evenodd"
        />
      </svg>
      <p className="flex-1 text-sm text-red-800 dark:text-red-300">{message}</p>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss"
          className="-m-3 flex h-11 w-11 flex-shrink-0 items-center justify-center text-red-500 hover:text-red-700 dark:hover:text-red-300"
        >
          <svg className="h-4 w-4" aria-hidden="true" viewBox="0 0 20 20" fill="currentColor">
            <path
              fillRule="evenodd"
              d="M4.293 4.293a1 1 0 011.414 0L10 8.586l4.293-4.293a1 1 0 111.414 1.414L11.414 10l4.293 4.293a1 1 0 01-1.414 1.414L10 11.414l-4.293 4.293a1 1 0 01-1.414-1.414L8.586 10 4.293 5.707a1 1 0 010-1.414z"
              clipRule="evenodd"
            />
          </svg>
        </button>
      )}
    </div>
);
