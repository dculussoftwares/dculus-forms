import React, { useState } from 'react';
import { Button } from '@dculus/ui';
import { cn } from '@dculus/utils';
import { isCardFormsEnabled } from '../../lib/config';
import { useTranslation } from '../../hooks/useTranslation';
import { FormStylePicker, type WizardFormStyle } from './FormStylePicker';

interface FormStyleSummaryProps {
  value: WizardFormStyle;
  onChange: (style: WizardFormStyle) => void;
  /** Extra line after the style name, e.g. that it comes from the template. */
  note?: string;
  className?: string;
}

/**
 * Later wizard steps: states the style already chosen on the first screen instead of asking again,
 * and opens the picker only when the owner wants to change it (without losing the work so far).
 */
export const FormStyleSummary: React.FC<FormStyleSummaryProps> = ({ value, onChange, note, className }) => {
  const { t } = useTranslation('createFormWizard');
  const [open, setOpen] = useState(false);
  if (!isCardFormsEnabled()) return null;

  return (
    <div className={cn('space-y-3', className)} data-testid="wizard-form-style-summary">
      <div className="flex items-center gap-2 text-sm">
        <span className="text-muted-foreground">{t('formStyle.label')}:</span>
        <span className="font-medium text-foreground">{t(`formStyle.options.${value}.title`)}</span>
        {note && (
          <span className="text-xs text-muted-foreground" data-testid="wizard-form-style-note">
            ({note})
          </span>
        )}
        <Button
          type="button"
          variant="link"
          size="sm"
          className="h-auto px-1"
          aria-expanded={open}
          data-testid="wizard-form-style-change"
          onClick={() => setOpen((previous) => !previous)}
        >
          {open ? t('formStyle.done') : t('formStyle.change')}
        </Button>
      </div>
      {open && <FormStylePicker value={value} onChange={onChange} />}
    </div>
  );
};
