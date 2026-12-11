import * as React from 'react';
import { Check, ImageOff } from 'lucide-react';
import { cn } from '@dculus/utils';
import { normalizeImageChoiceOptions, readImageChoiceAnswer } from '@dculus/types';

export interface ImageChoiceInputProps {
  /** Option labels, in display order. */
  options?: string[];
  /** One image address per option ('' or missing shows a placeholder). */
  optionImages?: string[];
  /** Allow several picks (checkbox semantics) instead of one (radio semantics). */
  multiple?: boolean;
  /** Selected option labels. A lone string (a radio-style value) is accepted too. */
  value?: string[] | string | null;
  /** Called with the new selection, in option order; [] when nothing is selected. */
  onChange?: (value: string[]) => void;
  onBlur?: () => void;
  /** Card mode: show A, B, C... hotkey badges on the tiles (decorative, aria-hidden). */
  showBadges?: boolean;
  /** Single-pick only: clicking the selected tile again (or Backspace/Delete/Escape) clears it. Pass false for required fields. */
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

const Tile: React.FC<{ label: string; src: string }> = ({ label, src }) => {
  const [failed, setFailed] = React.useState(false);
  // A new address deserves a new attempt
  React.useEffect(() => setFailed(false), [src]);
  return (
    <span className="relative block aspect-square w-full overflow-hidden bg-muted">
      {src && !failed ? (
        <img
          src={src}
          alt={label}
          loading="lazy"
          draggable={false}
          onError={() => setFailed(true)}
          className="h-full w-full object-cover"
        />
      ) : (
        <span
          data-testid="image-choice-placeholder"
          className="flex h-full w-full items-center justify-center text-muted-foreground"
        >
          <ImageOff className="h-8 w-8" aria-hidden="true" />
        </span>
      )}
    </span>
  );
};

/**
 * Picture-card choice for the Image choice field. One tile per option (image on top, label below);
 * an option without a usable image shows a placeholder, so it always stays selectable.
 *
 * Accessibility: single pick is a `radiogroup` with a roving tabindex (arrows move and select);
 * multiple is a `group` of `checkbox` buttons that are each tab stops. The image's alt text and the
 * tile's accessible name are the option label.
 */
export const ImageChoiceInput = React.forwardRef<HTMLDivElement, ImageChoiceInputProps>(
  (
    {
      options,
      optionImages,
      multiple = false,
      value,
      onChange,
      onBlur,
      allowClear = true,
      showBadges = false,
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
    const normalized = normalizeImageChoiceOptions(options, optionImages);
    const items = normalized.options;
    const images = normalized.optionImages;
    const picked = readImageChoiceAnswer(value).filter((label) => items.includes(label));
    // Single pick keeps one answer even if stale data holds several
    const selected = multiple ? picked : picked.slice(0, 1);
    const itemRefs = React.useRef<Array<HTMLButtonElement | null>>([]);
    const tabStopIndex = Math.max(0, items.findIndex((label) => selected.includes(label)));

    const commit = (next: string[]) => {
      if (disabled) return;
      // Keep the author's option order so equal selections always look equal
      onChange?.(items.filter((label) => next.includes(label)));
    };

    const toggle = (label: string) => {
      const isSelected = selected.includes(label);
      if (multiple) {
        commit(isSelected ? selected.filter((item) => item !== label) : [...selected, label]);
      } else if (isSelected) {
        if (allowClear) commit([]);
      } else {
        commit([label]);
      }
    };

    const handleKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
      if (disabled) return;
      let target: number | null = null;
      switch (event.key) {
        case 'ArrowRight':
        case 'ArrowDown':
          target = Math.min(items.length - 1, index + 1);
          break;
        case 'ArrowLeft':
        case 'ArrowUp':
          target = Math.max(0, index - 1);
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
          if (!multiple && allowClear && selected.length > 0) {
            event.preventDefault();
            commit([]);
          }
          return;
        default:
          return;
      }
      event.preventDefault();
      itemRefs.current[target]?.focus();
      // Radio semantics: moving selects. Checkboxes only move focus.
      if (!multiple) commit([items[target]]);
    };

    // Don't call onBlur while focus just moves between the tiles of this group
    const handleBlur = (event: React.FocusEvent<HTMLDivElement>) => {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) onBlur?.();
    };

    return (
      <div
        ref={ref}
        id={id}
        role={multiple ? 'group' : 'radiogroup'}
        aria-labelledby={ariaLabelledBy}
        aria-label={ariaLabelledBy ? undefined : ariaLabel ?? 'Image choices'}
        aria-disabled={disabled || undefined}
        aria-invalid={error || undefined}
        // aria-required is only valid on the radiogroup; a multi-pick group says it in its label
        aria-required={!multiple && ariaRequired ? true : undefined}
        aria-describedby={ariaDescribedBy}
        data-name={name}
        onBlur={handleBlur}
        // Programmatically focusable so form validation can focus (then blur) the group to mark it touched
        tabIndex={-1}
        className={cn(
          'outline-none grid min-w-0 grid-cols-[repeat(auto-fill,minmax(7.5rem,1fr))] gap-3',
          error && 'rounded-md ring-1 ring-[#ce5d55] ring-offset-2',
          className
        )}
      >
        {items.map((label, index) => {
          const isSelected = selected.includes(label);
          return (
            <button
              key={`${index}-${label}`}
              ref={(el) => {
                itemRefs.current[index] = el;
              }}
              type="button"
              role={multiple ? 'checkbox' : 'radio'}
              aria-checked={isSelected}
              aria-label={label}
              data-tile=""
              data-selected={isSelected ? 'true' : 'false'}
              tabIndex={multiple || index === tabStopIndex ? 0 : -1}
              disabled={disabled}
              onClick={() => toggle(label)}
              onKeyDown={(event) => handleKeyDown(event, index)}
              className={cn(
                'group relative flex min-w-0 flex-col overflow-hidden rounded-lg border-2 bg-background text-left transition-colors',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
                isSelected ? 'border-primary ring-2 ring-primary/30' : 'border-input hover:border-primary/50',
                disabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'
              )}
            >
              <Tile label={label} src={images[index] ?? ''} />
              {showBadges && index < 26 && (
                <span
                  aria-hidden="true"
                  data-testid="option-badge"
                  className="absolute left-2 top-2 flex h-5 w-5 items-center justify-center rounded bg-background/90 text-[11px] font-semibold leading-none text-foreground shadow"
                >
                  {String.fromCharCode(65 + (index % 26))}
                </span>
              )}
              {isSelected && (
                <span
                  data-check=""
                  className="absolute right-2 top-2 flex h-6 w-6 items-center justify-center rounded-full bg-primary text-primary-foreground shadow"
                >
                  <Check className="h-4 w-4" aria-hidden="true" />
                </span>
              )}
              <span className="block min-w-0 break-words px-3 py-2 text-sm font-medium text-foreground">{label}</span>
            </button>
          );
        })}
      </div>
    );
  }
);
ImageChoiceInput.displayName = 'ImageChoiceInput';
