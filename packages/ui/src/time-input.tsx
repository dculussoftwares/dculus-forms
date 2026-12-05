import * as React from 'react';
import { cn } from '@dculus/utils';
import { isStoredTimeValue, type TimeFormat } from '@dculus/types';

export interface TimeInputLabels {
  hour: string;
  minute: string;
  period: string;
  am: string;
  pm: string;
  /** Shown in an empty select. */
  empty: string;
}

const DEFAULT_LABELS: TimeInputLabels = {
  hour: 'Hour',
  minute: 'Minute',
  period: 'AM or PM',
  am: 'AM',
  pm: 'PM',
  empty: '--',
};

export interface TimeInputProps {
  /** The stored answer, "HH:mm" on a 24-hour clock; '' / undefined / null mean "no answer". */
  value?: string | null;
  /** Called with "HH:mm", or '' when the respondent clears the hour. */
  onChange?: (value: string) => void;
  onBlur?: () => void;
  /** How the picker is drawn. The stored value is always 24-hour. */
  timeFormat?: TimeFormat;
  disabled?: boolean;
  error?: boolean;
  id?: string;
  name?: string;
  className?: string;
  /** Visible/spoken text, so this package needs no i18n; pass translations to override the English defaults. */
  labels?: Partial<TimeInputLabels>;
  'aria-label'?: string;
  'aria-labelledby'?: string;
  /** Ids of the hint and error text that describe this answer. */
  'aria-describedby'?: string;
}

const pad = (n: number) => String(n).padStart(2, '0');
const MINUTES = Array.from({ length: 60 }, (_, i) => pad(i));

const selectClass = (error: boolean, disabled: boolean) =>
  cn(
    'h-10 min-w-0 rounded-md border bg-background px-2 text-sm tabular-nums text-foreground shadow-xs transition-colors',
    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1',
    error ? 'border-[#ce5d55]' : 'border-input',
    disabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'
  );

/**
 * Time-of-day widget: an hour and a minute select (plus AM/PM on a 12-hour clock).
 * Plain selects keep it keyboard- and screen-reader-friendly, and avoid the browsers'
 * inconsistent native time pickers. Picking an hour fills the minute with 00 (and
 * AM on a 12-hour clock) so a complete time is always stored; choosing "--" for the
 * hour clears the answer.
 */
export const TimeInput = React.forwardRef<HTMLSelectElement, TimeInputProps>(
  (
    {
      value,
      onChange,
      onBlur,
      timeFormat = '12h',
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
    const text = { ...DEFAULT_LABELS, ...labels };
    const is12h = timeFormat !== '24h';
    const stored = isStoredTimeValue(value) ? value : '';
    const [h24, m] = stored ? stored.split(':').map(Number) : [null, null];

    // A minute picked before an hour has nowhere to live in the stored value; keep it until the hour arrives.
    const [pendingMinute, setPendingMinute] = React.useState<number | null>(null);

    const period: 'am' | 'pm' | null = h24 === null ? null : h24 >= 12 ? 'pm' : 'am';
    const hourValue =
      h24 === null ? '' : is12h ? String(h24 % 12 === 0 ? 12 : h24 % 12) : pad(h24);
    const minuteValue = m === null ? (pendingMinute === null ? '' : pad(pendingMinute)) : pad(m);

    const emit = (hour24: number, minute: number) => onChange?.(`${pad(hour24)}:${pad(minute)}`);

    const to24 = (hour12: number, p: 'am' | 'pm') => (hour12 % 12) + (p === 'pm' ? 12 : 0);

    const handleHour = (raw: string) => {
      if (disabled) return;
      if (raw === '') {
        setPendingMinute(null);
        onChange?.('');
        return;
      }
      const picked = Number(raw);
      const minute = m ?? pendingMinute ?? 0;
      setPendingMinute(null);
      emit(is12h ? to24(picked, period ?? 'am') : picked, minute);
    };

    const handleMinute = (raw: string) => {
      if (disabled) return;
      if (raw === '') return;
      const picked = Number(raw);
      if (h24 === null) {
        setPendingMinute(picked);
        return;
      }
      emit(h24, picked);
    };

    const handlePeriod = (raw: string) => {
      if (disabled || h24 === null) return;
      emit(to24(h24 % 12 === 0 ? 12 : h24 % 12, raw === 'pm' ? 'pm' : 'am'), m ?? 0);
    };

    // Don't call onBlur while focus just moves between the selects of this group.
    const handleBlur = (event: React.FocusEvent<HTMLDivElement>) => {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) onBlur?.();
    };

    const hours = is12h
      ? Array.from({ length: 12 }, (_, i) => String(i + 1))
      : Array.from({ length: 24 }, (_, i) => pad(i));

    return (
      <div
        role="group"
        aria-label={ariaLabelledBy ? undefined : ariaLabel ?? 'Time'}
        aria-labelledby={ariaLabelledBy}
        aria-invalid={error || undefined}
        aria-describedby={ariaDescribedBy}
        data-name={name}
        onBlur={handleBlur}
        className={cn(
          'flex min-w-0 flex-wrap items-center gap-2',
          error && 'rounded-md ring-1 ring-[#ce5d55] ring-offset-2',
          className
        )}
      >
        <select
          ref={ref}
          id={id}
          aria-label={text.hour}
          value={hourValue}
          disabled={disabled}
          onChange={(e) => handleHour(e.target.value)}
          className={selectClass(error, disabled)}
        >
          <option value="">{text.empty}</option>
          {hours.map((h) => (
            <option key={h} value={h}>
              {h}
            </option>
          ))}
        </select>
        <span aria-hidden="true" className="text-muted-foreground">
          :
        </span>
        <select
          aria-label={text.minute}
          value={minuteValue}
          disabled={disabled}
          onChange={(e) => handleMinute(e.target.value)}
          className={selectClass(error, disabled)}
        >
          <option value="">{text.empty}</option>
          {MINUTES.map((minute) => (
            <option key={minute} value={minute}>
              {minute}
            </option>
          ))}
        </select>
        {is12h && (
          <select
            aria-label={text.period}
            value={period ?? ''}
            disabled={disabled || h24 === null}
            onChange={(e) => handlePeriod(e.target.value)}
            className={selectClass(error, disabled || h24 === null)}
          >
            <option value="" disabled>
              {text.empty}
            </option>
            <option value="am">{text.am}</option>
            <option value="pm">{text.pm}</option>
          </select>
        )}
      </div>
    );
  }
);
TimeInput.displayName = 'TimeInput';
