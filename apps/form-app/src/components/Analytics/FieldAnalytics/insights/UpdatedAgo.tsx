import React, { useEffect, useState } from 'react';
import { useTranslation } from '../../../../hooks/useTranslation';

/** "Updated 12s ago", re-evaluated every 10 seconds. */
export const UpdatedAgo: React.FC<{ stamp: number }> = ({ stamp }) => {
  const { t } = useTranslation('insights');
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 10_000);
    return () => clearInterval(id);
  }, []);
  const seconds = Math.max(0, Math.round((now - stamp) / 1000));
  const text =
    seconds < 10
      ? t('updated.justNow')
      : seconds < 60
        ? t('updated.seconds', { values: { count: seconds } })
        : t('updated.minutes', { values: { count: Math.floor(seconds / 60) } });
  return <span className="text-xs text-muted-foreground" data-testid="insights-updated">{text}</span>;
};
