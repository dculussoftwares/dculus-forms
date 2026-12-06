import React from 'react';
import { X } from 'lucide-react';
import { useTranslation } from '../../../../hooks/useTranslation';

interface Props {
  children: React.ReactNode;
  onDismiss: () => void;
  testId?: string;
}

/** A calm, dismissible one-line tip. */
export const DismissibleHint: React.FC<Props> = ({ children, onDismiss, testId }) => {
  const { t } = useTranslation('insights');
  return (
    <div data-testid={testId} className="flex items-start gap-2 rounded-lg border border-[var(--tf-border-medium)] bg-[var(--tf-faint)] px-3 py-2 text-sm text-foreground">
      <p className="flex-1">{children}</p>
      <button
        type="button"
        onClick={onDismiss}
        aria-label={t('hint.dismiss')}
        className="-m-1 flex-shrink-0 rounded p-1 text-muted-foreground hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
};
