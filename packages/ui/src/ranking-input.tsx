import * as React from 'react';
import { ArrowDown, ArrowUp, GripVertical } from 'lucide-react';
import { cn } from '@dculus/utils';
import { isCompleteRanking, normalizeRankingOptions } from '@dculus/types';

export interface RankingInputLabels {
  /** Hint under the list while the respondent hasn't ranked anything yet. */
  unranked: string;
  /** Button that accepts the order as listed. */
  keepOrder: string;
  /** Button that goes back to "not ranked". */
  clear: string;
  /** Per-row button names; `{option}` is replaced by the option's text. */
  moveUp: string;
  moveDown: string;
  /** Spoken name of the list when the field passes no aria-label. */
  list: string;
  /** Screen-reader announcements; `{option}`, `{position}` and `{total}` are replaced. */
  moved: string;
  dragStart: string;
  dropped: string;
  kept: string;
  cleared: string;
}

const DEFAULT_LABELS: RankingInputLabels = {
  unranked: 'Not ranked yet. Move an option or keep this order.',
  keepOrder: 'Keep this order',
  clear: 'Clear ranking',
  moveUp: 'Move {option} up',
  moveDown: 'Move {option} down',
  list: 'Ranking',
  moved: '{option} moved to position {position} of {total}.',
  dragStart: 'Picked up {option}, position {position} of {total}.',
  dropped: '{option} dropped at position {position} of {total}.',
  kept: 'Ranking saved in the listed order.',
  cleared: 'Ranking cleared.',
};

const fill = (template: string, vars: Record<string, string | number>): string =>
  template.replace(/\{(\w+)\}/g, (_, key: string) => String(vars[key] ?? ''));

export interface RankingInputProps {
  /** The stored answer: the options in rank order. Anything that isn't a full ranking of `options` means "not ranked". */
  value?: string[] | unknown;
  /** The options to rank, in their listed order. */
  options?: string[];
  /** Called with the full ranking (first = best), or [] when the respondent clears it. */
  onChange?: (value: string[]) => void;
  onBlur?: () => void;
  /** Show a "Clear ranking" button once ranked. Pass false for required fields. */
  allowClear?: boolean;
  disabled?: boolean;
  error?: boolean;
  id?: string;
  name?: string;
  className?: string;
  /** Visible/spoken text, so this package needs no i18n; pass translations to override the English defaults. */
  labels?: Partial<RankingInputLabels>;
  'aria-label'?: string;
  'aria-labelledby'?: string;
  /** Ids of the hint and error text that describe this answer. */
  'aria-describedby'?: string;
}

/**
 * Orders a list of options. Until the respondent acts, the list shows the options as listed with a
 * muted "not ranked yet" state and the stored answer stays empty; the first move (or "Keep this
 * order") stores the complete ranking.
 *
 * Accessibility: every row has real "Move up" / "Move down" buttons (Tab to them, Enter/Space to
 * press), so ranking never needs a pointer; mouse users can also drag a row by its handle. Each
 * change is announced through a polite live region (the new position out of the total), and focus
 * stays on the button that was used, following the row. Rows wrap long text and the list shrinks
 * inside narrow grid columns.
 */
export const RankingInput = React.forwardRef<HTMLDivElement, RankingInputProps>(
  (
    {
      value,
      options,
      onChange,
      onBlur,
      allowClear = true,
      disabled = false,
      error = false,
      id,
      name,
      className,
      labels,
      'aria-label': ariaLabel,
      'aria-labelledby': ariaLabelledBy,
      'aria-describedby': ariaDescribedBy,
    },
    ref
  ) => {
    const text: RankingInputLabels = { ...DEFAULT_LABELS, ...labels };
    const choices = React.useMemo(() => normalizeRankingOptions(options), [options]);
    const ranked = isCompleteRanking(value, choices);
    const order: string[] = ranked ? (value as string[]) : choices;

    const [announcement, setAnnouncement] = React.useState('');
    const [dragIndex, setDragIndex] = React.useState<number | null>(null);
    const [overIndex, setOverIndex] = React.useState<number | null>(null);
    // The button to focus after a move: [row index, 'up' | 'down']
    const pendingFocus = React.useRef<[number, 'up' | 'down'] | null>(null);
    const buttonRefs = React.useRef<Record<string, HTMLButtonElement | null>>({});

    React.useEffect(() => {
      const target = pendingFocus.current;
      if (!target) return;
      pendingFocus.current = null;
      const [index, direction] = target;
      const button = buttonRefs.current[`${index}-${direction}`];
      // At an edge the pressed button is disabled now; hand focus to its partner
      if (button && !button.disabled) button.focus();
      else buttonRefs.current[`${index}-${direction === 'up' ? 'down' : 'up'}`]?.focus();
    }, [order]);

    const commit = (next: string[]) => {
      if (!disabled) onChange?.(next);
    };

    const move = (from: number, to: number, focus?: 'up' | 'down') => {
      if (disabled || to < 0 || to >= order.length) return;
      const option = order[from];
      if (from === to) return;
      const next = [...order];
      next.splice(from, 1);
      next.splice(to, 0, option);
      if (focus) pendingFocus.current = [to, focus];
      setAnnouncement(fill(text.moved, { option, position: to + 1, total: order.length }));
      commit(next);
    };

    // Focus moving between the controls of this list isn't leaving the field
    const handleBlur = (event: React.FocusEvent<HTMLDivElement>) => {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) onBlur?.();
    };

    const endDrag = () => {
      setDragIndex(null);
      setOverIndex(null);
    };

    if (choices.length === 0) return null;

    return (
      <div
        ref={ref}
        id={id}
        data-name={name}
        // The named group is what a failed "next" focuses, and what Tab enters, so it carries the
        // question and its error; the list inside keeps only its list semantics
        role="group"
        aria-labelledby={ariaLabelledBy}
        aria-label={ariaLabelledBy ? undefined : ariaLabel ?? text.list}
        aria-describedby={ariaDescribedBy}
        aria-invalid={error || undefined}
        // Focusable only by script: react-hook-form focuses it to mark the field touched and show its error
        tabIndex={-1}
        onBlur={handleBlur}
        className={cn(
          'flex min-w-0 flex-col gap-2 outline-none',
          error && 'rounded-md ring-1 ring-[#ce5d55] ring-offset-2',
          className
        )}
      >
        <ol
          className="m-0 flex min-w-0 list-none flex-col gap-2 p-0"
        >
          {order.map((option, index) => {
            const isDragging = dragIndex === index;
            const isOver = overIndex === index && dragIndex !== null && dragIndex !== index;
            return (
              <li
                key={`${option}-${index}`}
                draggable={!disabled}
                onDragStart={(event) => {
                  setDragIndex(index);
                  event.dataTransfer.effectAllowed = 'move';
                  event.dataTransfer.setData('text/plain', option);
                  setAnnouncement(fill(text.dragStart, { option, position: index + 1, total: order.length }));
                }}
                onDragOver={(event) => {
                  if (dragIndex === null) return;
                  event.preventDefault();
                  event.dataTransfer.dropEffect = 'move';
                  if (overIndex !== index) setOverIndex(index);
                }}
                onDrop={(event) => {
                  event.preventDefault();
                  if (dragIndex !== null && dragIndex !== index) {
                    const next = [...order];
                    next.splice(dragIndex, 1);
                    next.splice(index, 0, order[dragIndex]);
                    setAnnouncement(fill(text.dropped, { option: order[dragIndex], position: index + 1, total: order.length }));
                    commit(next);
                  }
                  endDrag();
                }}
                onDragEnd={endDrag}
                className={cn(
                  'flex min-w-0 items-center gap-2 rounded-md border bg-background px-2 py-1.5 text-sm transition-colors',
                  isOver ? 'border-primary bg-accent' : 'border-input',
                  isDragging && 'opacity-50',
                  disabled && 'opacity-60'
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    'flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold tabular-nums',
                    ranked ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground'
                  )}
                >
                  {index + 1}
                </span>
                <GripVertical
                  aria-hidden="true"
                  className={cn('h-4 w-4 shrink-0 text-muted-foreground', disabled ? 'cursor-not-allowed' : 'cursor-grab')}
                />
                <span className="min-w-0 flex-1 break-words">
                  <span className="sr-only">{ranked ? `${index + 1}. ` : ''}</span>
                  {option}
                </span>
                <span className="flex shrink-0 items-center gap-1">
                  <button
                    ref={(el) => {
                      buttonRefs.current[`${index}-up`] = el;
                    }}
                    type="button"
                    disabled={disabled || index === 0}
                    aria-label={fill(text.moveUp, { option })}
                    onClick={() => move(index, index - 1, 'up')}
                    className="flex h-8 w-8 items-center justify-center rounded-md border border-input text-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <ArrowUp aria-hidden="true" className="h-4 w-4" />
                  </button>
                  <button
                    ref={(el) => {
                      buttonRefs.current[`${index}-down`] = el;
                    }}
                    type="button"
                    disabled={disabled || index === order.length - 1}
                    aria-label={fill(text.moveDown, { option })}
                    onClick={() => move(index, index + 1, 'down')}
                    className="flex h-8 w-8 items-center justify-center rounded-md border border-input text-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <ArrowDown aria-hidden="true" className="h-4 w-4" />
                  </button>
                </span>
              </li>
            );
          })}
        </ol>

        {!ranked ? (
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <span data-df-muted="" className="min-w-0 text-xs text-muted-foreground">{text.unranked}</span>
            <button
              type="button"
              disabled={disabled}
              onClick={() => {
                setAnnouncement(text.kept);
                commit([...order]);
              }}
              className="rounded-md border border-input px-2 py-1 text-xs font-medium hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
            >
              {text.keepOrder}
            </button>
          </div>
        ) : (
          allowClear && (
            <div>
              <button
                type="button"
                disabled={disabled}
                onClick={() => {
                  setAnnouncement(text.cleared);
                  commit([]);
                }}
                data-df-muted=""
                className="rounded-md px-1 py-0.5 text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
              >
                {text.clear}
              </button>
            </div>
          )
        )}

        <span className="sr-only" role="status" aria-live="polite">
          {announcement}
        </span>
      </div>
    );
  }
);
RankingInput.displayName = 'RankingInput';
