import React, { useEffect, useState } from 'react';
import { Button } from '@dculus/ui';
import { useTranslation } from '../../../hooks/useTranslation';
import { SheetFileStatus } from './SheetFileStatus';
import { useStepStates } from './useStepStates';

interface BackfillOfferProps {
  automationId: string;
  name: string;
  onClose: () => void;
}

/** Shown after an automation is turned on: responses that arrived while it was off can be added. */
export const BackfillOffer: React.FC<BackfillOfferProps> = ({ automationId, name, onClose }) => {
  const { t } = useTranslation('connections');
  const { states, isOn } = useStepStates(automationId);
  const [nodeIds, setNodeIds] = useState<string[]>([]);

  // Kept once found, so the panel stays to show progress and the result. Later answers can add more.
  const missing = states.filter((s) => s.pendingResponses > 0).map((s) => s.nodeId).join(' ');
  useEffect(() => {
    if (missing) setNodeIds((current) => [...new Set([...current, ...missing.split(' ')])]);
  }, [missing]);

  if (nodeIds.length === 0 || !isOn) return null;
  return (
    <section
      aria-label={t('offer.title', { values: { name } })}
      className="space-y-3 rounded-xl bg-white p-4 dark:bg-card"
      style={{ border: '1px solid var(--tf-border-medium)' }}
      data-testid="backfill-offer"
    >
      <div className="flex items-start justify-between gap-3">
        <h2 className="min-w-0 break-words text-sm font-semibold" style={{ color: 'var(--tf-dark)' }}>
          {t('offer.title', { values: { name } })}
        </h2>
        <Button type="button" variant="ghost" size="sm" onClick={onClose}>
          {t('offer.close')}
        </Button>
      </div>
      {nodeIds.map((nodeId) => (
        <SheetFileStatus key={nodeId} automationId={automationId} nodeId={nodeId} />
      ))}
    </section>
  );
};
