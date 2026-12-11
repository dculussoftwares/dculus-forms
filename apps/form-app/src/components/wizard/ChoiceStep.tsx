import React from 'react';
import { Badge, Button } from '@dculus/ui';
import { cn } from '@dculus/utils';
import { FileText, GraduationCap, LayoutTemplate } from 'lucide-react';
import { isCardFormsEnabled } from '../../lib/config';
import { useTranslation } from '../../hooks/useTranslation';
import AIIcon from '../icons/AIIcon';
import { ChoiceTiles } from './ChoiceTiles';
import { FormStylePicker, type WizardFormStyle } from './FormStylePicker';

export type WizardFormType = 'form' | 'quiz';
export type WizardStartMode = 'ai' | 'template' | 'blank';

interface ChoiceStepProps {
  formType: WizardFormType;
  onFormTypeChange: (type: WizardFormType) => void;
  formStyle: WizardFormStyle;
  onFormStyleChange: (style: WizardFormStyle) => void;
  onStart: (mode: WizardStartMode) => void;
}

const START_ICONS: Record<WizardStartMode, React.ReactNode> = {
  ai: <AIIcon className="h-6 w-6 text-[rgb(37,99,235)]" />,
  template: <LayoutTemplate className="h-6 w-6" />,
  blank: <FileText className="h-6 w-6" />,
};

const Section: React.FC<{ number: number; title: string; children: React.ReactNode }> = ({ number, title, children }) => (
  <section className="space-y-3">
    <h2 className="text-base font-semibold text-foreground">
      {number}. {title}
    </h2>
    {children}
  </section>
);

/** First wizard screen: what to make, how people answer, and how to start (one click proceeds). */
export const ChoiceStep: React.FC<ChoiceStepProps> = ({
  formType, onFormTypeChange, formStyle, onFormStyleChange, onStart,
}) => {
  const { t } = useTranslation('createFormWizard');
  // With card forms off there is no style question, so the numbering closes the gap
  const showStyle = isCardFormsEnabled();

  return (
    <div className="w-full max-w-3xl space-y-8 pb-8">
      <h1 className="text-3xl font-bold text-foreground">{t('choice.title')}</h1>

      <Section number={1} title={t('choice.typeHeading')}>
        <ChoiceTiles<WizardFormType>
          value={formType}
          onChange={onFormTypeChange}
          ariaLabel={t('choice.typeHeading')}
          options={[
            {
              value: 'form',
              label: t('choice.types.form.title'),
              sub: t('choice.types.form.sub'),
              testId: 'wizard-type-form',
              visual: <FileText className="h-6 w-6" aria-hidden="true" />,
            },
            {
              value: 'quiz',
              label: t('choice.types.quiz.title'),
              sub: t('choice.types.quiz.sub'),
              testId: 'wizard-type-quiz',
              visual: <GraduationCap className="h-6 w-6" aria-hidden="true" />,
            },
          ]}
        />
      </Section>

      {showStyle && (
        <Section number={2} title={t('choice.styleHeading')}>
          <FormStylePicker value={formStyle} onChange={onFormStyleChange} />
        </Section>
      )}

      <Section number={showStyle ? 3 : 2} title={t('choice.heading')}>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {(['ai', 'template', 'blank'] as const).map((mode) => (
            <Button
              key={mode}
              type="button"
              variant="ghost"
              data-testid={`wizard-start-${mode}`}
              onClick={() => onStart(mode)}
              className={cn(
                'h-auto flex-col items-start justify-start gap-2 whitespace-normal rounded-2xl border-2 p-5 text-left text-foreground transition-all hover:-translate-y-0.5 hover:shadow-lg hover:text-foreground',
                mode === 'ai'
                  ? 'border-[rgba(37,99,235,0.35)] bg-[rgba(59,130,246,0.06)] hover:bg-[rgba(59,130,246,0.1)]'
                  : 'border-border bg-card hover:border-primary/40 hover:bg-muted/50'
              )}
            >
              <span className="flex w-full items-center justify-between gap-2">
                {START_ICONS[mode]}
                {mode === 'ai' && (
                  <Badge className="border-0 bg-[rgb(37,99,235)] px-2 py-0.5 text-[10px] text-white">
                    {t('choice.ai.badge')}
                  </Badge>
                )}
              </span>
              <span className="block text-lg font-semibold">{t(`choice.${mode}.title`)}</span>
              <span className="block text-sm font-normal leading-relaxed text-muted-foreground">
                {t(mode === 'template' && formType === 'quiz' ? 'choice.template.quizDescription' : `choice.${mode}.description`)}
              </span>
            </Button>
          ))}
        </div>
      </Section>
    </div>
  );
};
