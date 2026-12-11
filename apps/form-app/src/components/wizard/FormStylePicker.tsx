import React from 'react';
import { PageModeType } from '@dculus/types';
import { cn } from '@dculus/utils';
import { isCardFormsEnabled } from '../../lib/config';
import { useTranslation } from '../../hooks/useTranslation';

/** What the create wizard lets the owner pick: whole pages (classic) or one question per screen. */
export type WizardFormStyle = 'classic' | 'cards';

/**
 * Layout keys a wizard form style contributes. Classic adds nothing, so the created schema stays
 * byte-identical to before (no `pageMode` key written).
 */
/** The style a stored layout already uses (e.g. a template's), as a wizard choice. */
export const wizardFormStyleOf = (layout: { pageMode?: unknown } | null | undefined): WizardFormStyle =>
  layout?.pageMode === PageModeType.CARDS ? 'cards' : 'classic';

export const formStyleLayoutPatch = (style: WizardFormStyle): { pageMode?: PageModeType } =>
  style === 'cards' ? { pageMode: PageModeType.CARDS } : {};

interface FormStylePickerProps {
  value: WizardFormStyle;
  onChange: (style: WizardFormStyle) => void;
  /** Spacing around the section; defaults to the appearance step's. */
  className?: string;
}

/** "Form style" choice in the create wizard. Renders nothing unless `VITE_ENABLE_CARD_FORMS` is on. */
export const FormStylePicker: React.FC<FormStylePickerProps> = ({ value, onChange, className = 'mb-6' }) => {
  const { t } = useTranslation('createFormWizard');
  if (!isCardFormsEnabled()) return null;

  const options: Array<{ style: WizardFormStyle; label: string; sub: string }> = [
    { style: 'classic', label: t('ai.formStyleOptions.classic'), sub: t('ai.formStyleOptions.classicSub') },
    { style: 'cards', label: t('ai.formStyleOptions.cards'), sub: t('ai.formStyleOptions.cardsSub') },
  ];

  // Roving radio group: arrows move + select, like native radios (same as the Design drawer)
  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const forward = event.key === 'ArrowRight' || event.key === 'ArrowDown';
    const back = event.key === 'ArrowLeft' || event.key === 'ArrowUp';
    if (!forward && !back) return;
    event.preventDefault();
    const index = options.findIndex((option) => option.style === value);
    const next = options[(index + (forward ? 1 : -1) + options.length) % options.length];
    onChange(next.style);
    (event.currentTarget.querySelector(`[data-testid="wizard-form-style-${next.style}"]`) as HTMLElement | null)?.focus();
  };

  return (
    <div className={className} data-testid="wizard-form-style-section">
      <h2 className="text-sm font-semibold text-foreground mb-3">{t('ai.formStyle')}</h2>
      <div role="radiogroup" aria-label={t('ai.formStyle')} onKeyDown={onKeyDown} className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {options.map((option) => (
          <button
            key={option.style}
            type="button"
            role="radio"
            aria-checked={value === option.style}
            tabIndex={value === option.style ? 0 : -1}
            data-testid={`wizard-form-style-${option.style}`}
            onClick={() => onChange(option.style)}
            className={cn(
              'rounded-xl border-2 px-4 py-2.5 text-left transition-all',
              value === option.style
                ? 'border-primary bg-primary/5 text-primary'
                : 'border-border bg-background text-muted-foreground hover:border-primary/40 hover:text-foreground'
            )}
          >
            <span className="block text-sm font-medium">{option.label}</span>
            <span className="block text-xs opacity-80">{option.sub}</span>
          </button>
        ))}
      </div>
    </div>
  );
};
