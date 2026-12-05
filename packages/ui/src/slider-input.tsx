import * as React from 'react';
import { cn } from '@dculus/utils';
import { formatSliderValue, isSliderValueValid, normalizeSliderConfig, snapSliderValue } from '@dculus/types';

export interface SliderInputLabels {
  /** Shown instead of a number while nothing is chosen. */
  noAnswer: string;
  /** Text of the clear button. */
  clear: string;
}

const DEFAULT_LABELS: SliderInputLabels = { noAnswer: 'No answer', clear: 'Clear' };

export interface SliderInputProps {
  /** The answer; '' / undefined / null mean "no answer". */
  value?: number | '' | null;
  /** Called with the chosen number (always an allowed position), or '' when cleared. */
  onChange?: (value: number | '') => void;
  onBlur?: () => void;
  minValue?: number;
  maxValue?: number;
  step?: number;
  /** Text under the left and right ends of the track (the bounds are shown when missing). */
  lowLabel?: string;
  highLabel?: string;
  /** Show the chosen number above the track. Defaults to true. */
  showValue?: boolean;
  /** Show a Clear button once answered. Pass false for required fields. */
  allowClear?: boolean;
  disabled?: boolean;
  error?: boolean;
  id?: string;
  name?: string;
  'aria-labelledby'?: string;
  'aria-label'?: string;
  /** Ids of the hint and error text that describe this answer. */
  'aria-describedby'?: string;
  /** Visible text for the widget's own strings (this package has no i18n). */
  labels?: Partial<SliderInputLabels>;
  className?: string;
}

/**
 * Slider for the Slider field, built on the native range input (keyboard, touch and screen
 * reader support come with it). Until the respondent moves it the answer stays empty and the
 * thumb sits muted at the middle: a slider can't otherwise tell "left at 50" from "never touched".
 */
export const SliderInput = React.forwardRef<HTMLInputElement, SliderInputProps>(
  (
    {
      value,
      onChange,
      onBlur,
      minValue,
      maxValue,
      step,
      lowLabel,
      highLabel,
      showValue = true,
      allowClear = true,
      disabled = false,
      error = false,
      id,
      name,
      className,
      labels,
      'aria-labelledby': ariaLabelledBy,
      'aria-label': ariaLabel,
      'aria-describedby': ariaDescribedBy,
    },
    ref
  ) => {
    const config = normalizeSliderConfig({ minValue, maxValue, step });
    const text = { ...DEFAULT_LABELS, ...labels };
    // A stored number that is off the grid or outside the range (the field was edited after it
    // was answered) is no answer: the server would reject it, so show it as empty rather than snapped.
    const hasValue = typeof value === 'number' && Number.isFinite(value);
    const answered = hasValue && isSliderValueValid(value, config);
    const stale = hasValue && !answered;
    const onChangeRef = React.useRef(onChange);
    onChangeRef.current = onChange;
    React.useEffect(() => {
      // Keep the form value in step with what is shown, so required validation applies
      if (stale && !disabled) onChangeRef.current?.('');
    }, [stale, disabled]);
    const current = answered ? (value as number) : snapSliderValue((config.minValue + config.maxValue) / 2, config);
    const display = formatSliderValue(current);

    const commit = (raw: string) => {
      if (disabled) return;
      const parsed = Number(raw);
      if (Number.isFinite(parsed)) onChange?.(snapSliderValue(parsed, config));
    };

    // Don't call onBlur while focus just moves between the track and the clear button
    const handleBlur = (event: React.FocusEvent<HTMLDivElement>) => {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) onBlur?.();
    };

    return (
      <div
        onBlur={handleBlur}
        aria-invalid={error || undefined}
        className={cn(
          'flex min-w-0 flex-col gap-2',
          error && 'rounded-md ring-1 ring-[#ce5d55] ring-offset-2',
          className
        )}
      >
        {(showValue || (allowClear && answered)) && (
          <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
            {showValue ? (
              <output
                htmlFor={id}
                data-testid="slider-value"
                className={cn(
                  'min-w-0 break-all text-lg font-semibold tabular-nums',
                  answered ? 'text-foreground' : 'text-muted-foreground'
                )}
              >
                {answered ? display : text.noAnswer}
              </output>
            ) : (
              <span />
            )}
            {allowClear && answered && !disabled && (
              <button
                type="button"
                onClick={() => onChange?.('')}
                data-df-muted=""
                className="rounded text-sm text-muted-foreground underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {text.clear}
              </button>
            )}
          </div>
        )}
        <input
          ref={ref}
          id={id}
          name={name}
          type="range"
          min={config.minValue}
          max={config.maxValue}
          step={config.step}
          value={current}
          disabled={disabled}
          aria-label={ariaLabelledBy ? undefined : ariaLabel}
          aria-labelledby={ariaLabelledBy}
          aria-valuetext={answered ? display : text.noAnswer}
          aria-invalid={error || undefined}
          aria-describedby={ariaDescribedBy}
          data-answered={answered ? 'true' : 'false'}
          onChange={(event) => commit(event.target.value)}
          // A press on the thumb itself fires no change event; still count it as an answer
          onPointerUp={(event) => {
            if (!answered) commit(event.currentTarget.value);
          }}
          // Home/End/arrows on a thumb already at that end change nothing, so no change event fires
          onKeyUp={(event) => {
            if (!answered && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown'].includes(event.key)) {
              commit(event.currentTarget.value);
            }
          }}
          className={cn(
            'h-6 w-full min-w-0 cursor-pointer accent-primary',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 rounded',
            !answered && 'opacity-60',
            disabled && 'cursor-not-allowed opacity-50'
          )}
        />
        <div data-df-muted="" className="flex min-w-0 justify-between gap-3 text-xs text-muted-foreground">
          <span className="min-w-0 break-words">{lowLabel || formatSliderValue(config.minValue)}</span>
          <span className="min-w-0 break-words text-right">{highLabel || formatSliderValue(config.maxValue)}</span>
        </div>
      </div>
    );
  }
);
SliderInput.displayName = 'SliderInput';
