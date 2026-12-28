import React from 'react';
import { useTranslation } from '../../../hooks/useTranslation';
import type { AutomationView } from './useAutomationView';

interface ViewToggleProps {
  view: AutomationView;
  canShowSteps: boolean;
  onChange: (view: AutomationView) => void;
  /** Id of the note explaining why Steps is unavailable. */
  noteId: string;
}

export const ViewToggle: React.FC<ViewToggleProps> = ({ view, canShowSteps, onChange, noteId }) => {
  const { t } = useTranslation('automations');

  return (
    <div
      role="group"
      aria-label={t('builder.view.label')}
      className="flex shrink-0 rounded-lg p-0.5"
      style={{ backgroundColor: 'var(--tf-tab-bg)' }}
    >
      {(['steps', 'canvas'] as const).map((option) => {
        const isDisabled = option === 'steps' && !canShowSteps;
        const isOn = option === view;
        return (
          <button
            key={option}
            type="button"
            aria-pressed={isOn}
            disabled={isDisabled}
            aria-describedby={isDisabled ? noteId : undefined}
            onClick={() => !isOn && onChange(option)}
            data-testid={`automation-view-${option}`}
            className={`h-8 rounded-md px-3 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 ${isOn ? 'bg-white shadow-sm dark:bg-card' : ''}`}
            style={{ color: 'var(--tf-dark)' }}
          >
            {t(`builder.view.${option}`)}
          </button>
        );
      })}
    </div>
  );
};
