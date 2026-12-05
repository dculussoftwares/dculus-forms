import * as React from 'react';
import { normalizeUrlValue } from '@dculus/types';
import { AffixedInput } from './affixed-input';

export interface UrlInputProps {
  /** The stored answer; '' / undefined / null mean "no answer". */
  value?: string | null;
  onChange?: (value: string) => void;
  onBlur?: () => void;
  placeholder?: string;
  prefixText?: string;
  suffixText?: string;
  disabled?: boolean;
  error?: boolean;
  id?: string;
  name?: string;
  className?: string;
  'aria-label'?: string;
  'aria-labelledby'?: string;
  /** Ids of the hint and error text that describe this answer. */
  'aria-describedby'?: string;
  /** Whether an answer is required (spoken by screen readers). */
  'aria-required'?: boolean;
}

/**
 * Website address input. It is a plain text box (a native `type="url"` box would reject
 * "example.com" before we could complete it); when the respondent leaves the field,
 * a missing scheme is completed to "https://". What can't be a web address is left
 * as typed so the field's validation can explain it.
 */
export const UrlInput = React.forwardRef<HTMLInputElement, UrlInputProps>(
  (
    {
      value,
      onChange,
      onBlur,
      placeholder = 'https://example.com',
      prefixText,
      suffixText,
      disabled,
      error,
      id,
      name,
      className,
      'aria-label': ariaLabel,
      'aria-labelledby': ariaLabelledBy,
      'aria-describedby': ariaDescribedBy,
      'aria-required': ariaRequired,
    },
    ref
  ) => {
    const text = typeof value === 'string' ? value : '';

    const complete = () => {
      const normalized = normalizeUrlValue(text);
      if (normalized !== null && normalized !== text) onChange?.(normalized);
    };

    const handleBlur = () => {
      complete();
      onBlur?.();
    };

    return (
      <AffixedInput
        ref={ref}
        id={id}
        name={name}
        type="text"
        inputMode="url"
        autoComplete="url"
        autoCapitalize="none"
        spellCheck={false}
        value={text}
        onChange={(event) => onChange?.(event.target.value)}
        onBlur={handleBlur}
        // Enter submits the form without blurring first
        onKeyDown={(event) => {
          if (event.key === 'Enter') complete();
        }}
        placeholder={placeholder}
        prefixText={prefixText}
        suffixText={suffixText}
        disabled={disabled}
        invalid={error}
        className={className}
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        aria-describedby={ariaDescribedBy}
        aria-required={ariaRequired || undefined}
        aria-invalid={error || undefined}
      />
    );
  }
);
UrlInput.displayName = 'UrlInput';
