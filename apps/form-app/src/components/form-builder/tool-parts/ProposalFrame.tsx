import React from 'react';
import { Check, X } from 'lucide-react';
import { cn } from '@dculus/utils';

interface Props {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  tone?: 'default' | 'danger';
  /** Set once the user has decided; replaces the buttons. */
  status?: { label: string; done: boolean } | null;
  children?: React.ReactNode;
  /** Buttons, shown while there is something to decide or to do. */
  actions?: React.ReactNode;
  testId: string;
}

/** The look every card in the chat shares: what will happen, then the buttons or the outcome. */
const ProposalFrame: React.FC<Props> = ({ icon: Icon, title, tone = 'default', status, children, actions, testId }) => (
  <div
    data-testid={testId}
    className={cn(
      'rounded-xl border bg-card p-3 text-sm shadow-sm',
      tone === 'danger' && !status ? 'border-red-300 dark:border-red-900' : 'border-border'
    )}
  >
    <p className="flex items-start gap-2 font-medium text-foreground">
      <Icon className={cn('mt-0.5 h-4 w-4 shrink-0', tone === 'danger' && !status ? 'text-red-600' : 'text-primary')} />
      <span className="min-w-0 break-words">{title}</span>
    </p>
    {children && <div className="mt-2 space-y-1.5 text-xs text-muted-foreground">{children}</div>}
    {(status || actions) && (
      <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
        {status && (
          <span
            role="status"
            className={cn('mr-auto inline-flex items-center gap-1 text-xs font-medium', status.done ? 'text-green-700 dark:text-green-400' : 'text-muted-foreground')}
          >
            {status.done ? <Check className="h-3.5 w-3.5" /> : <X className="h-3.5 w-3.5" />}
            {status.label}
          </span>
        )}
        {actions}
      </div>
    )}
  </div>
);

export default ProposalFrame;
