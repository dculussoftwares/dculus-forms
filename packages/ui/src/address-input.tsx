import * as React from 'react';
import { cn } from '@dculus/utils';
import {
  ADDRESS_PARTS,
  ADDRESS_PART_MAX_LENGTH,
  isAddressObject,
  isEmptyAddressValue,
  normalizeAddressValue,
  type AddressPart,
  type AddressValue,
} from '@dculus/types';
import { AffixedInput } from './affixed-input';

export type AddressInputLabels = Record<AddressPart, string>;

const DEFAULT_LABELS: AddressInputLabels = {
  line1: 'Address line 1',
  line2: 'Address line 2',
  city: 'City',
  state: 'State / Province / Region',
  postalCode: 'Postal / ZIP code',
  country: 'Country',
};

const AUTOCOMPLETE: Record<AddressPart, string> = {
  line1: 'address-line1',
  line2: 'address-line2',
  city: 'address-level2',
  state: 'address-level1',
  postalCode: 'postal-code',
  country: 'country-name',
};

export interface AddressInputProps {
  /** The stored answer; '' / undefined / null mean "no answer". Parts the field doesn't show are ignored. */
  value?: AddressValue | '' | null | unknown;
  /** Called with the parts as typed; '' when every part was cleared. Leaving the group trims the text. */
  onChange?: (value: AddressValue | '') => void;
  onBlur?: () => void;
  /** Which parts to show (display order is always the canonical one). Defaults to all six. */
  shownParts?: readonly AddressPart[];
  /** Parts the respondent must fill in; they get a "required" mark and `aria-required`. */
  requiredParts?: readonly AddressPart[];
  /** Pre-fills the country box while the whole address is still empty. */
  defaultCountry?: string;
  disabled?: boolean;
  error?: boolean;
  id?: string;
  name?: string;
  className?: string;
  /** Visible/spoken text, so this package needs no i18n; pass translations to override the English defaults. */
  labels?: Partial<AddressInputLabels>;
  'aria-label'?: string;
  'aria-labelledby'?: string;
  /** Ids of the hint and error text that describe this answer. */
  'aria-describedby'?: string;
}

const readPart = (value: unknown, part: AddressPart): string => {
  if (!isAddressObject(value)) return '';
  const raw = value[part];
  return typeof raw === 'string' ? raw : '';
};

// Street lines take a whole row; the short parts share rows and wrap on narrow columns.
const FULL_ROW: ReadonlySet<AddressPart> = new Set<AddressPart>(['line1', 'line2']);

/**
 * Structured address entry. Each shown part is a labelled text box (never a placeholder-only
 * label), with browser autofill hints. The stored answer is an object holding only the parts that
 * were filled in, so what a respondent types is exactly what is stored (trimmed when focus leaves).
 *
 * Accessibility: a `group` with one visible label per box; the ref goes to the first box so
 * validation can move focus to it. Boxes wrap (`min-w-0`) inside narrow grid columns.
 */
export const AddressInput = React.forwardRef<HTMLInputElement, AddressInputProps>(
  (
    {
      value,
      onChange,
      onBlur,
      shownParts,
      requiredParts = [],
      defaultCountry,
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
    const text: AddressInputLabels = { ...DEFAULT_LABELS, ...labels };
    const parts = ADDRESS_PARTS.filter((part) => !shownParts || shownParts.includes(part));
    const baseId = React.useId();
    const empty = isEmptyAddressValue(value);

    // Set once the respondent has emptied the country box, so the default does not come back
    const [countryCleared, setCountryCleared] = React.useState(false);

    // While nothing has been entered the country box shows the field's default country
    const display = (part: AddressPart): string =>
      part === 'country' && empty && defaultCountry && !countryCleared ? defaultCountry : readPart(value, part);

    const emit = (part: AddressPart, next: string) => {
      if (part === 'country') setCountryCleared(next === '');
      const result: AddressValue = {};
      for (const shown of parts) {
        const current = shown === part ? next : display(shown);
        if (current !== '') result[shown] = current;
      }
      onChange?.(Object.keys(result).length > 0 ? result : '');
    };

    // Focus moving between the boxes of this group isn't leaving the field
    const handleBlur = (event: React.FocusEvent<HTMLDivElement>) => {
      if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
      if (!empty) {
        // Trim stray spaces and drop blank parts (an all-blank address is already treated as empty)
        const trimmed = normalizeAddressValue(value, parts);
        if (JSON.stringify(trimmed) !== JSON.stringify(value)) onChange?.(trimmed);
      }
      onBlur?.();
    };

    return (
      <div
        id={id}
        role="group"
        aria-label={ariaLabelledBy ? undefined : ariaLabel ?? 'Address'}
        aria-labelledby={ariaLabelledBy}
        aria-invalid={error || undefined}
        aria-describedby={ariaDescribedBy}
        data-name={name}
        onBlur={handleBlur}
        className={cn('flex min-w-0 flex-wrap gap-3', className)}
      >
        {parts.map((part, index) => {
          const inputId = `${baseId}-${part}`;
          const required = requiredParts.includes(part);
          return (
            <div
              key={part}
              className={cn('flex min-w-0 flex-col gap-1', FULL_ROW.has(part) ? 'basis-full' : 'min-w-[9rem] flex-1 basis-[9rem]')}
            >
              <label htmlFor={inputId} className="text-xs font-medium text-muted-foreground">
                {text[part]}
                {required && (
                  <span aria-hidden="true" className="ml-0.5 text-[#ce5d55]">
                    *
                  </span>
                )}
              </label>
              <AffixedInput
                ref={index === 0 ? ref : undefined}
                id={inputId}
                name={name ? `${name}.${part}` : undefined}
                type="text"
                autoComplete={AUTOCOMPLETE[part]}
                autoCapitalize={part === 'postalCode' ? 'characters' : 'words'}
                maxLength={ADDRESS_PART_MAX_LENGTH[part]}
                value={display(part)}
                onChange={(event) => emit(part, event.target.value)}
                disabled={disabled}
                invalid={error}
                aria-required={required || undefined}
              />
            </div>
          );
        })}
      </div>
    );
  }
);
AddressInput.displayName = 'AddressInput';
