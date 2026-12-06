import React from 'react';
import { PenTool, CheckCircle2, MinusCircle } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@dculus/ui';
import { FieldAnalyticsLoader } from './BaseChartComponents';
import { SelectionFieldAnalyticsData } from '../../../hooks/useFieldAnalytics';
import { useTranslation } from '../../../hooks/useTranslation';
import { StatTile, EmptyState, DataTableToggle } from './shared';
import { SIGNATURE } from './analyticsColors';

interface SignatureFieldAnalyticsProps {
  data: SelectionFieldAnalyticsData;
  fieldLabel?: string;
  fieldType?: string;
  totalResponses: number;
  answeredResponses?: number;
  loading?: boolean;
}

// The server reports a signature in the selection shape under fixed English keys
const SIGNED_KEY = 'Signed';
const NOT_SIGNED_KEY = 'Not signed';

/** Signed vs not signed, with one consistent set of numbers (no "selection" wording). */
export const SignatureFieldAnalytics: React.FC<SignatureFieldAnalyticsProps> = ({ data, totalResponses, loading }) => {
  const { t } = useTranslation('selectionFieldAnalytics');

  if (loading) return <FieldAnalyticsLoader statCount={3} chartCount={1} />;

  const signed = data?.options?.find((o) => o.option === SIGNED_KEY)?.count ?? 0;
  const notSigned = data?.options?.find((o) => o.option === NOT_SIGNED_KEY)?.count ?? 0;
  const total = signed + notSigned;

  if (!data || total === 0) {
    return <EmptyState title={t('emptyState.title')} description={t('emptyState.subtitle')} icon={<PenTool className="h-6 w-6" />} />;
  }

  const signedPct = (signed / total) * 100;
  const notSignedPct = 100 - signedPct;
  const caption = t('signature.title');

  const parts = [
    { key: 'signed', label: t('signature.signed'), count: signed, pct: signedPct, color: SIGNATURE.signed, icon: CheckCircle2 },
    { key: 'notSigned', label: t('signature.notSigned'), count: notSigned, pct: notSignedPct, color: SIGNATURE.notSigned, icon: MinusCircle },
  ];

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StatTile
          label={t('signature.signedCount')}
          value={signed.toLocaleString()}
          hint={t('signature.ofResponses', { values: { total } })}
          icon={<CheckCircle2 className="h-4 w-4" />}
        />
        <StatTile
          label={t('signature.notSignedCount')}
          value={notSigned.toLocaleString()}
          hint={t('signature.ofResponses', { values: { total } })}
          icon={<MinusCircle className="h-4 w-4" />}
        />
        <StatTile
          label={t('signature.rate')}
          value={`${signedPct.toFixed(1)}%`}
          hint={t('signature.rateHint', { values: { total: totalResponses || total } })}
          icon={<PenTool className="h-4 w-4" />}
        />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{caption}</CardTitle>
        </CardHeader>
        <CardContent>
          <DataTableToggle
            caption={caption}
            columns={[t('signature.status'), t('choice.responses'), t('choice.share')]}
            rows={parts.map((p) => [p.label, p.count, `${p.pct.toFixed(1)}%`])}
          >
            <div>
              <div className="flex h-6 w-full overflow-hidden rounded-full bg-[var(--tf-faint)]" role="img" aria-label={parts.map((p) => `${p.label}: ${p.count} (${Math.round(p.pct)}%)`).join(', ')}>
                {parts.map((p) => (
                  <div key={p.key} style={{ width: `${p.pct}%`, backgroundColor: p.color }} />
                ))}
              </div>
              <ul className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
                {parts.map((p) => {
                  const Icon = p.icon;
                  return (
                    <li key={p.key} className="flex items-center gap-2 text-sm min-w-0">
                      <span className="h-3 w-3 flex-shrink-0 rounded-sm" style={{ backgroundColor: p.color }} aria-hidden="true" />
                      <Icon className="h-4 w-4 flex-shrink-0 text-muted-foreground" aria-hidden="true" />
                      <span className="truncate text-foreground">{p.label}</span>
                      <span className="ml-auto font-medium tabular-nums text-primary">
                        {p.count.toLocaleString()}
                        <span className="ml-1.5 text-xs text-muted-foreground">{Math.round(p.pct)}%</span>
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          </DataTableToggle>
        </CardContent>
      </Card>
    </div>
  );
};
