import React from 'react';
import { PageModeType, resolvePageMode } from '@dculus/types';
import { isCardFormsEnabled } from '../../lib/config';
import { useTranslation } from '../../hooks/useTranslation';
import { ChoiceTiles } from './ChoiceTiles';
import { FormStylePreview } from './FormStylePreview';

/** What the create wizard lets the owner pick: whole pages (classic) or one question per screen (card). */
export type WizardFormStyle = 'classic' | 'cards';

/**
 * Layout keys a wizard form style contributes. Classic adds nothing, so the created schema stays
 * byte-identical to before (no `pageMode` key written).
 */
export const formStyleLayoutPatch = (style: WizardFormStyle): { pageMode?: PageModeType } =>
  style === 'cards' ? { pageMode: PageModeType.CARDS } : {};

/** The wizard style a stored layout already has (a template's own look). */
export const wizardFormStyleOf = (layout: { pageMode?: unknown } | null | undefined): WizardFormStyle =>
  resolvePageMode(layout) === PageModeType.CARDS ? 'cards' : 'classic';

interface FormStylePickerProps {
  value: WizardFormStyle;
  onChange: (style: WizardFormStyle) => void;
}

/** "Card form or Classic form" choice. Renders nothing unless `VITE_ENABLE_CARD_FORMS` is on. */
export const FormStylePicker: React.FC<FormStylePickerProps> = ({ value, onChange }) => {
  const { t } = useTranslation('createFormWizard');
  if (!isCardFormsEnabled()) return null;

  return (
    <div data-testid="wizard-form-style-section">
      <ChoiceTiles<WizardFormStyle>
        value={value}
        onChange={onChange}
        ariaLabel={t('formStyle.label')}
        options={(['cards', 'classic'] as const).map((style) => ({
          value: style,
          label: t(`formStyle.options.${style}.title`),
          sub: t(`formStyle.options.${style}.sub`),
          testId: `wizard-form-style-${style}`,
          visual: <FormStylePreview style={style} />,
        }))}
      />
    </div>
  );
};
