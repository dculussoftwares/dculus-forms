import React from 'react';
import { Badge, Button } from '@dculus/ui';
import { cn } from '@dculus/utils';
import {
  ArrowRight,
  FileText,
  GraduationCap,
  LayoutTemplate,
} from 'lucide-react';
import { isCardFormsEnabled } from '../../lib/config';
import { isAiAvailable } from '../../lib/edition';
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
  /** `null` until the owner picks how to start; Next stays disabled meanwhile. */
  startMode: WizardStartMode | null;
  onStartModeChange: (mode: WizardStartMode) => void;
  /** Leave the first screen with the selected start mode. */
  onNext: () => void;
}

const START_MODES: WizardStartMode[] = ['ai', 'template', 'blank'];

const START_ICONS: Record<WizardStartMode, React.ReactNode> = {
  ai: <AIIcon className="h-6 w-6 text-[rgb(37,99,235)]" />,
  template: <LayoutTemplate className="h-6 w-6" />,
  blank: <FileText className="h-6 w-6" />,
};

const Section: React.FC<{
  number: number;
  title: string;
  children: React.ReactNode;
}> = ({ number, title, children }) => (
  <section className="space-y-3">
    <h2 className="text-base font-semibold text-foreground">
      {number}. {title}
    </h2>
    {children}
  </section>
);

/** First wizard screen: pick what to make, how people answer and how to start, then press Next. Nothing here advances on its own. */
export const ChoiceStep: React.FC<ChoiceStepProps> = ({
  formType,
  onFormTypeChange,
  formStyle,
  onFormStyleChange,
  startMode,
  onStartModeChange,
  onNext,
}) => {
  const { t } = useTranslation('createFormWizard');
  // With card forms off there is no style question, so the numbering closes the gap
  const showStyle = isCardFormsEnabled();
  const startModes = isAiAvailable() ? START_MODES : START_MODES.filter((mode) => mode !== 'ai');

  // The start cards are one radio group: arrows move and select, like the tiles above
  const onStartKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const forward = event.key === 'ArrowRight' || event.key === 'ArrowDown';
    const back = event.key === 'ArrowLeft' || event.key === 'ArrowUp';
    if (!forward && !back) return;
    event.preventDefault();
    const index = startMode ? startModes.indexOf(startMode) : forward ? -1 : 0;
    const next =
      startModes[
        (index + (forward ? 1 : -1) + startModes.length) % startModes.length
      ];
    onStartModeChange(next);
    (
      event.currentTarget.querySelector(
        `[data-testid="wizard-start-${next}"]`
      ) as HTMLElement | null
    )?.focus();
  };

  return (
    <div className="w-full max-w-3xl">
      <div className="space-y-8 pb-8">
        <h1 className="text-3xl font-bold text-foreground">
          {t('choice.title')}
        </h1>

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
                visual: (
                  <GraduationCap className="h-6 w-6" aria-hidden="true" />
                ),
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
          <div
            role="radiogroup"
            aria-label={t('choice.heading')}
            onKeyDown={onStartKeyDown}
            className={cn('grid grid-cols-1 gap-3', startModes.length === 3 ? 'sm:grid-cols-3' : 'sm:grid-cols-2')}
          >
            {startModes.map((mode) => {
              const selected = startMode === mode;
              return (
                <Button
                  key={mode}
                  type="button"
                  variant="ghost"
                  role="radio"
                  aria-checked={selected}
                  tabIndex={selected || (startMode === null && mode === startModes[0]) ? 0 : -1}
                  data-testid={`wizard-start-${mode}`}
                  onClick={() => onStartModeChange(mode)}
                  className={cn(
                    'h-auto flex-col items-start justify-start gap-2 whitespace-normal rounded-2xl border-2 p-5 text-left text-foreground transition-all hover:text-foreground',
                    selected
                      ? 'border-primary bg-primary/5 shadow-md ring-2 ring-primary/20 hover:bg-primary/5'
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
                  <span className="block text-lg font-semibold">
                    {t(`choice.${mode}.title`)}
                  </span>
                  <span className="block text-sm font-normal leading-relaxed text-muted-foreground">
                    {t(
                      mode === 'template' && formType === 'quiz'
                        ? 'choice.template.quizDescription'
                        : `choice.${mode}.description`
                    )}
                  </span>
                </Button>
              );
            })}
          </div>
        </Section>
      </div>

      {/* Sticky so Next is always in reach, however tall the screen gets */}
      <div className="sticky bottom-0 -mx-6 flex justify-end border-t border-border bg-background/95 px-6 py-4 backdrop-blur">
        <Button
          type="button"
          size="lg"
          data-testid="wizard-next"
          disabled={startMode === null}
          onClick={onNext}
          className="gap-2"
        >
          {t('next')}
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Button>
      </div>
    </div>
  );
};
