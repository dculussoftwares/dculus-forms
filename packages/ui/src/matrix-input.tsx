import * as React from 'react';
import { cn } from '@dculus/utils';
import { isMatrixAnswerShape, type MatrixAnswer, type MatrixItem } from '@dculus/types';

export interface MatrixInputProps {
  rows: MatrixItem[];
  columns: MatrixItem[];
  /** `{ rowId: columnId }`; anything else (a stale '' or a malformed value) means "no answers". */
  value?: unknown;
  onChange?: (value: MatrixAnswer) => void;
  onBlur?: () => void;
  /** Show a "Clear answers" button (pass false for required fields). */
  allowClear?: boolean;
  disabled?: boolean;
  error?: boolean;
  id?: string;
  name?: string;
  'aria-label'?: string;
  'aria-labelledby'?: string;
  /** Ids of the hint and error text that describe this answer. */
  'aria-describedby'?: string;
  className?: string;
  /** Text for the clear button; the widget has no i18n framework. */
  clearLabel?: string;
}

/** Below this width a wide table can't fit, so each row becomes its own small group. */
const COMPACT_BREAKPOINT_PX = 520;

/**
 * Matrix / Likert grid: one single-choice question per row, all on the same scale.
 *
 * Built from native radio inputs (one group per row), so arrow keys move within a row, Tab
 * moves between rows and screen readers announce "<row>: <column>". Wide containers render a
 * table with column headers; narrow ones (phones, grid columns) stack each row as a labelled
 * group of wrapping choices, so nothing scrolls sideways.
 */
export const MatrixInput = React.forwardRef<HTMLDivElement, MatrixInputProps>(
  (
    {
      rows,
      columns,
      value,
      onChange,
      onBlur,
      allowClear = false,
      disabled = false,
      error = false,
      id,
      name,
      className,
      'aria-label': ariaLabel,
      'aria-labelledby': ariaLabelledBy,
      'aria-describedby': ariaDescribedBy,
      clearLabel = 'Clear answers',
    },
    forwardedRef
  ) => {
    const answers: MatrixAnswer = isMatrixAnswerShape(value) ? value : {};
    const baseName = name ?? id ?? 'matrix';
    const rootRef = React.useRef<HTMLDivElement | null>(null);
    const [compact, setCompact] = React.useState(false);

    const setRefs = (node: HTMLDivElement | null) => {
      rootRef.current = node;
      if (typeof forwardedRef === 'function') forwardedRef(node);
      else if (forwardedRef) forwardedRef.current = node;
    };

    React.useEffect(() => {
      const node = rootRef.current;
      if (!node || typeof ResizeObserver === 'undefined') return undefined;
      const update = () => setCompact(node.getBoundingClientRect().width < COMPACT_BREAKPOINT_PX);
      update();
      const observer = new ResizeObserver(update);
      observer.observe(node);
      return () => observer.disconnect();
    }, []);

    const choose = (rowId: string, columnId: string) => {
      if (disabled) return;
      onChange?.({ ...answers, [rowId]: columnId });
    };

    // Blur only counts once focus leaves the whole grid, not when it moves between radios
    const handleBlur = (event: React.FocusEvent<HTMLDivElement>) => {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) onBlur?.();
    };

    const hasAnswers = Object.keys(answers).length > 0;

    const radio = (row: MatrixItem, column: MatrixItem, extraClass?: string) => (
      <input
        type="radio"
        name={`${baseName}-${row.id}`}
        value={column.id}
        checked={answers[row.id] === column.id}
        disabled={disabled}
        aria-label={`${row.label}: ${column.label}`}
        data-testid={`matrix-radio-${row.id}-${column.id}`}
        onChange={() => choose(row.id, column.id)}
        className={cn('h-4 w-4 shrink-0 cursor-pointer accent-primary disabled:cursor-not-allowed', extraClass)}
      />
    );

    return (
      <div
        ref={setRefs}
        id={id}
        tabIndex={-1}
        data-name={name}
        role="group"
        aria-labelledby={ariaLabelledBy}
        aria-label={ariaLabelledBy ? undefined : ariaLabel}
        aria-describedby={ariaDescribedBy}
        aria-invalid={error || undefined}
        onBlur={handleBlur}
        className={cn(
          'min-w-0 max-w-full space-y-2 outline-none',
          error && 'rounded-md ring-1 ring-[#ce5d55] ring-offset-2',
          disabled && 'opacity-80',
          className
        )}
      >
        {compact ? (
          <div className="space-y-3" data-testid="matrix-compact">
            {rows.map((row) => (
              <fieldset key={row.id} className="min-w-0 rounded-md border border-input p-3">
                <legend className="max-w-full break-words px-1 text-sm font-medium">{row.label}</legend>
                <div className="flex flex-wrap gap-x-4 gap-y-2">
                  {columns.map((column) => (
                    <label key={column.id} className="flex min-w-0 cursor-pointer items-center gap-2 text-sm">
                      {radio(row, column)}
                      <span className="min-w-0 break-words">{column.label}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
            ))}
          </div>
        ) : (
          <table className="w-full table-fixed border-collapse text-sm" data-testid="matrix-table">
            <thead>
              <tr>
                <td className="w-1/4 p-1" />
                {columns.map((column) => (
                  <th
                    key={column.id}
                    scope="col"
                    className="break-words px-1 py-2 text-center text-xs font-medium text-muted-foreground"
                  >
                    {column.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, index) => (
                <tr key={row.id} className={cn(index % 2 === 0 && 'bg-muted/40')}>
                  <th scope="row" className="break-words p-2 text-left text-sm font-medium">
                    {row.label}
                  </th>
                  {columns.map((column) => (
                    <td key={column.id} className="p-2 text-center">
                      {radio(row, column)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {allowClear && !disabled && hasAnswers && (
          <button
            type="button"
            data-testid="matrix-clear"
            onClick={() => onChange?.({})}
            className="rounded text-xs font-medium text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {clearLabel}
          </button>
        )}
      </div>
    );
  }
);
MatrixInput.displayName = 'MatrixInput';
