import * as React from 'react';
import { cn } from '@dculus/utils';
import { getYesNoLabels, isYesNoValue, type YesNoValue } from '@dculus/types';

export interface YesNoInputProps {
  /** The stored answer: 'yes' or 'no'; anything else means "no answer". */
  value?: YesNoValue | '' | null;
  /** Called with 'yes' or 'no', or '' when the respondent clears the answer. */
  onChange?: (value: YesNoValue | '') => void;
  onBlur?: () => void;
  /** Button text; blank or missing falls back to "Yes" / "No". */
  yesLabel?: string;
  noLabel?: string;
  /** Clicking the selected button again (or Backspace/Delete) clears it. Pass false for required fields. */
  allowClear?: boolean;
  disabled?: boolean;
  error?: boolean;
  id?: string;
  name?: string;
  'aria-labelledby'?: string;
  'aria-label'?: string;
  /** Ids of the hint and error text that describe this answer. */
  'aria-describedby'?: string;
  /** Whether an answer is required (spoken by screen readers). */
  'aria-required'?: boolean;
  className?: string;
}

/**
 * Two-button choice for the Yes/No field. The stored answer is 'yes' or 'no', never the
 * label, so renaming a button never orphans existing answers.
 *
 * Accessibility: a `radiogroup` with a roving tabindex. Arrow keys move and select,
 * Home/End jump, Backspace/Delete/Escape clear when clearing is allowed. The buttons
 * wrap on very narrow columns instead of overflowing.
 *
 * The forwarded ref points at the tab-stop button (the selected one, else the first), so
 * a form library's `ref.focus()` lands on a focusable answer control.
 */
export const YesNoInput = React.forwardRef<HTMLButtonElement, YesNoInputProps>(
  (
    {
      value,
      onChange,
      onBlur,
      yesLabel,
      noLabel,
      allowClear = true,
      disabled = false,
      error = false,
      id,
      name,
      className,
      'aria-labelledby': ariaLabelledBy,
      'aria-label': ariaLabel,
      'aria-describedby': ariaDescribedBy,
      'aria-required': ariaRequired,
    },
    ref
  ) => {
    const labels = getYesNoLabels({ yesLabel, noLabel });
    const selected: YesNoValue | null = isYesNoValue(value) ? value : null;
    const items: Array<{ key: YesNoValue; label: string }> = [
      { key: 'yes', label: labels.yes },
      { key: 'no', label: labels.no },
    ];
    const itemRefs = React.useRef<Array<HTMLButtonElement | null>>([]);
    // The selected button is the tab stop; with no answer, the first one is.
    const tabStop: YesNoValue = selected ?? 'yes';

    const commit = (next: YesNoValue | '') => {
      if (!disabled) onChange?.(next);
    };

    const handleKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
      if (disabled) return;
      let target: number | null = null;
      switch (event.key) {
        case 'ArrowRight':
        case 'ArrowDown':
          target = (index + 1) % items.length;
          break;
        case 'ArrowLeft':
        case 'ArrowUp':
          target = (index - 1 + items.length) % items.length;
          break;
        case 'Home':
          target = 0;
          break;
        case 'End':
          target = items.length - 1;
          break;
        case 'Backspace':
        case 'Delete':
        case 'Escape':
          if (allowClear && selected !== null) {
            event.preventDefault();
            commit('');
          }
          return;
        default:
          return;
      }
      event.preventDefault();
      commit(items[target].key);
      itemRefs.current[target]?.focus();
    };

    // Don't call onBlur while focus just moves between the buttons of this group.
    const handleBlur = (event: React.FocusEvent<HTMLDivElement>) => {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) onBlur?.();
    };

    return (
      <div
        id={id}
        role="radiogroup"
        aria-labelledby={ariaLabelledBy}
        aria-label={ariaLabelledBy ? undefined : ariaLabel ?? 'Yes or no'}
        aria-disabled={disabled || undefined}
        aria-invalid={error || undefined}
        aria-required={ariaRequired || undefined}
        aria-describedby={ariaDescribedBy}
        data-name={name}
        onBlur={handleBlur}
        className={cn(
          'flex min-w-0 flex-wrap items-center gap-2',
          error && 'rounded-md ring-1 ring-[#ce5d55] ring-offset-2',
          className
        )}
      >
        {items.map((item, index) => {
          const isSelected = item.key === selected;
          return (
            <button
              key={item.key}
              ref={(el) => {
                itemRefs.current[index] = el;
                if (item.key !== tabStop) return;
                if (typeof ref === 'function') ref(el);
                else if (ref) ref.current = el;
              }}
              type="button"
              role="radio"
              aria-checked={isSelected}
              tabIndex={item.key === tabStop ? 0 : -1}
              disabled={disabled}
              onClick={() => commit(isSelected && allowClear ? '' : item.key)}
              onKeyDown={(e) => handleKeyDown(e, index)}
              className={cn(
                'h-10 min-w-[5rem] max-w-full flex-1 break-words rounded-md border px-4 text-sm font-medium transition-colors',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1',
                isSelected
                  ? 'border-primary bg-primary text-primary-foreground'
                  : 'border-input bg-background text-foreground hover:bg-accent hover:text-accent-foreground',
                disabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'
              )}
            >
              {item.label}
            </button>
          );
        })}
      </div>
    );
  }
);
YesNoInput.displayName = 'YesNoInput';
