import React, { useMemo } from 'react';
import {
  CheckboxField,
  CheckboxFieldValidation,
  TextFieldValidation,
  TextInputField,
} from '@dculus/types';
import type { FormDesignTokens } from '@dculus/types';
import {
  Button,
  FieldPreview,
  FormThemeContext,
  buttonTokenClass,
  resolveFormTheme,
  useFormFonts,
} from '@dculus/ui';
import { cn } from '@dculus/utils';

interface BrandPreviewCardProps {
  tokens: FormDesignTokens | undefined;
  title: string;
  nameLabel: string;
  namePlaceholder: string;
  optionLabel: string;
  primaryLabel: string;
  secondaryLabel: string;
  /** Brand logo shown above the heading (brand kit preview). */
  logoUrl?: string | null;
  /** Render as the dark scheme (brand kit preview). */
  scheme?: 'light' | 'dark';
}

/**
 * Always-visible sample form (heading, input, checkbox, buttons) that renders the
 * current tokens with the same primitives and classes the viewer uses, so every
 * control in the drawer has an instant, unambiguous effect.
 */
export const BrandPreviewCard: React.FC<BrandPreviewCardProps> = ({
  tokens,
  title,
  nameLabel,
  namePlaceholder,
  optionLabel,
  primaryLabel,
  secondaryLabel,
  logoUrl,
  scheme = 'light',
}) => {
  useFormFonts(tokens);
  const theme = useMemo(() => resolveFormTheme(tokens, scheme), [tokens, scheme]);
  const dark = scheme === 'dark';

  const nameField = useMemo(
    () =>
      new TextInputField(
        'brand-preview-name',
        nameLabel,
        '',
        '',
        '',
        namePlaceholder,
        new TextFieldValidation(false)
      ),
    [nameLabel, namePlaceholder]
  );
  const optionField = useMemo(
    () =>
      new CheckboxField(
        'brand-preview-option',
        // A non-empty label stops FieldPreview falling back to its English "Checkbox" type name
        optionLabel,
        [optionLabel],
        '',
        '',
        '',
        new CheckboxFieldValidation(false),
        [optionLabel]
      ),
    [optionLabel]
  );

  return (
    <FormThemeContext.Provider value={theme}>
      <div
        data-testid="brand-preview-card"
        aria-hidden="true"
        className={cn(
          'space-y-3 rounded-xl border p-4',
          dark ? 'dark border-gray-700 bg-gray-800 text-gray-100' : 'border-[var(--tf-border-medium)] bg-white text-gray-900'
        )}
        style={{
          ...theme.cssVars,
          ...(theme.hasSurface ? { backgroundColor: 'var(--df-surface)' } : null),
          ...(tokens?.bodyFont ? { fontFamily: 'var(--df-font-body)' } : null),
        }}
      >
        {logoUrl && <img src={logoUrl} alt="" className="h-8 w-auto max-w-[160px] object-contain" />}
        <h4
          className="text-base font-semibold"
          style={tokens?.headingFont ? { fontFamily: 'var(--df-font-heading)' } : undefined}
        >
          {title}
        </h4>
        <FieldPreview field={nameField} disabled />
        <FieldPreview field={optionField} disabled hideLabel />
        <div className="flex gap-2 pt-1">
          <Button type="button" tabIndex={-1} size="sm" className={buttonTokenClass(theme)}>
            {primaryLabel}
          </Button>
          <Button
            type="button"
            tabIndex={-1}
            size="sm"
            variant="ghost"
            className={cn(dark ? 'text-gray-300' : 'text-gray-600', theme.hasPrimary && 'text-[color:var(--df-primary)]')}
          >
            {secondaryLabel}
          </Button>
        </div>
      </div>
    </FormThemeContext.Provider>
  );
};

export default BrandPreviewCard;
