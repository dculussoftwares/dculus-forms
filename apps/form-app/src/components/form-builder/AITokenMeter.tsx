// apps/form-app/src/components/form-builder/AITokenMeter.tsx
import React from 'react';
import { useQuery } from '@apollo/client/react';
import { cn } from '@dculus/utils';
import { AI_TOKEN_USAGE } from '../../graphql/aiChat';
import { useTranslation } from '../../hooks/useTranslation';
import { isSelfHostedEdition } from '../../lib/edition';
import { pricingPath } from '../../lib/upgradeAnalytics';
import { PaywallImpression } from '../subscription/PaywallImpression';

interface Props {
  organizationId: string;
}

const AITokenMeter: React.FC<Props> = ({ organizationId }) => {
  const { t } = useTranslation('aiEditDrawer');
  const { data } = useQuery(AI_TOKEN_USAGE, {
    variables: { organizationId },
    pollInterval: 30_000,
    fetchPolicy: 'cache-and-network',
    // Self-hosted instances have no AI-credit cap, so there is nothing to meter.
    skip: isSelfHostedEdition(),
  });

  const usage = data?.aiTokenUsage;
  if (!usage) return null;

  const { creditsUsed, creditsLimit, resetAt } = usage;
  const pct = creditsLimit > 0 ? Math.min(100, Math.round((creditsUsed / creditsLimit) * 100)) : 100;
  const resetInstant = new Date(resetAt);
  // A reset date that has already passed is stale (the period has not rolled over), so it is not shown
  const resetDate =
    !isNaN(resetInstant.getTime()) && resetInstant.getTime() > Date.now()
      ? new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(resetInstant)
      : null;

  const barColor =
    pct >= 100 ? 'bg-red-500' : pct >= 80 ? 'bg-amber-400' : 'bg-green-500';
  const textColor =
    pct >= 100 ? 'text-red-600' : pct >= 80 ? 'text-amber-600' : 'text-muted-foreground';

  return (
    <div className="border-t border-border px-3 py-2">
      <div className="flex items-center justify-between mb-1">
        <span className="text-xs text-muted-foreground">{t('tokenMeter.label')}</span>
        <span className={cn('text-xs font-medium', textColor)}>
          {t('tokenMeter.creditsUsed', {
            values: {
              used: creditsUsed.toLocaleString(),
              limit: creditsLimit.toLocaleString(),
            },
          })}
        </span>
      </div>
      <div className="h-1.5 w-full rounded-full bg-muted overflow-hidden">
        <div
          className={cn('h-full rounded-full transition-all duration-500', barColor)}
          style={{ width: `${pct}%` }}
        />
      </div>
      <div className="mt-1 flex items-center justify-between">
        <span className={cn('text-xs', textColor)}>
          {t('tokenMeter.used', { values: { percent: pct } })}
        </span>
        {resetDate && (
          <span className="text-xs text-muted-foreground">
            {t('tokenMeter.resets', { values: { date: resetDate } })}
          </span>
        )}
      </div>
      {pct >= 100 && (
        <p className="mt-1 text-xs text-red-600">
          <PaywallImpression gate="ai_credits" surface="ai_editor" />
          {t('tokenMeter.limitReached')}{' '}
          <a href={pricingPath('paywall')} className="underline">{t('tokenMeter.upgrade')}</a>
        </p>
      )}
    </div>
  );
};

export default AITokenMeter;
