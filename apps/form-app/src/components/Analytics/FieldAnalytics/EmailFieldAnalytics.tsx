import React from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@dculus/ui';
import { Mail, CheckCircle, Globe, Building } from 'lucide-react';
import { FieldAnalyticsLoader } from './BaseChartComponents';
import { EmailFieldAnalyticsData } from '../../../hooks/useFieldAnalytics';
import { useTranslation } from '../../../hooks/useTranslation';
import { StatTile, EmptyState, HorizontalBars } from './shared';
import { ChoiceDistribution } from './ChoiceDistribution';
import { POSITIVE, NEGATIVE, SERIES_PRIMARY, categoricalColor } from './analyticsColors';

interface EmailFieldAnalyticsProps {
  data: EmailFieldAnalyticsData;
  fieldLabel?: string;
  fieldType?: string;
  totalResponses: number;
  answeredResponses?: number;
  loading?: boolean;
}

export const EmailFieldAnalytics: React.FC<EmailFieldAnalyticsProps> = ({ data, totalResponses, loading }) => {
  const { t } = useTranslation('emailFieldAnalytics');

  if (loading) return <FieldAnalyticsLoader />;

  const total = data ? data.validEmails + data.invalidEmails : 0;
  if (!data || total === 0) {
    return <EmptyState title={t('emptyState.title')} description={t('emptyState.subtitle')} icon={<Mail className="h-6 w-6" />} />;
  }

  const domains = data.domains ?? [];
  const providers = data.popularProviders ?? [];
  const tlds = data.topLevelDomains ?? [];
  const topDomain = domains[0];
  const topProvider = providers[0];
  const responseRate = totalResponses > 0 ? Math.min(100, (total / totalResponses) * 100) : 0;
  const type = data.corporateVsPersonal ?? { corporate: 0, personal: 0, unknown: 0 };
  const typeTotal = type.corporate + type.personal + type.unknown;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatTile
          label={t('stats.totalEmails')}
          value={total.toLocaleString()}
          hint={t('stats.responseRate', { values: { percentage: responseRate.toFixed(0), total: totalResponses } })}
          icon={<Mail className="h-4 w-4" />}
        />
        <StatTile
          label={t('stats.validEmails')}
          value={`${data.validationRate.toFixed(1)}%`}
          hint={t('stats.validOf', { values: { valid: data.validEmails, total } })}
          icon={<CheckCircle className="h-4 w-4" />}
        />
        <StatTile
          label={t('stats.topDomain')}
          value={topDomain ? topDomain.domain : t('stats.noDomains')}
          hint={topDomain ? t('stats.countShare', { values: { count: topDomain.count, percentage: topDomain.percentage.toFixed(1) } }) : undefined}
          icon={<Globe className="h-4 w-4" />}
        />
        <StatTile
          label={t('stats.topProvider')}
          value={topProvider ? topProvider.provider : t('stats.noProviders')}
          hint={topProvider ? t('stats.countShare', { values: { count: topProvider.count, percentage: topProvider.percentage.toFixed(1) } }) : undefined}
          icon={<Building className="h-4 w-4" />}
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card>
          <CardHeader>
            <CardTitle>{t('validationStatus.title')}</CardTitle>
          </CardHeader>
          <CardContent>
            <HorizontalBars
              ariaLabel={t('validationStatus.title')}
              items={[
                { label: t('validationStatus.valid'), value: data.validEmails, color: POSITIVE },
                { label: t('validationStatus.invalid'), value: data.invalidEmails, color: NEGATIVE },
              ]}
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{t('corporatePersonal.title')}</CardTitle>
          </CardHeader>
          <CardContent>
            {typeTotal === 0 ? (
              <p className="text-sm text-muted-foreground">{t('corporatePersonal.noData')}</p>
            ) : (
              <>
                <ChoiceDistribution
                  ariaLabel={t('corporatePersonal.title')}
                  countLabel={t('stats.totalEmails')}
                  defaultView="donut"
                  items={[
                    { label: t('corporatePersonal.corporate'), count: type.corporate, color: categoricalColor(0) },
                    { label: t('corporatePersonal.personal'), count: type.personal, color: categoricalColor(1) },
                    { label: t('corporatePersonal.unknown'), count: type.unknown, neutral: true },
                  ]}
                />
                <p className="mt-3 text-xs text-muted-foreground">{t('corporatePersonal.note')}</p>
              </>
            )}
          </CardContent>
        </Card>
      </div>

      {domains.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>{t('commonDomains.title')}</CardTitle>
          </CardHeader>
          <CardContent>
            <HorizontalBars
              ariaLabel={t('commonDomains.title')}
              color={SERIES_PRIMARY}
              maxItems={10}
              items={domains.map((d) => ({ label: d.domain, value: d.count, percentage: d.percentage }))}
            />
          </CardContent>
        </Card>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {providers.length > 0 && (
          <Card>
            <CardHeader>
              <CardTitle>{t('providers.title')}</CardTitle>
            </CardHeader>
            <CardContent>
              <HorizontalBars
                ariaLabel={t('providers.title')}
                color={categoricalColor(2)}
                maxItems={8}
                items={providers.map((p) => ({ label: p.provider, value: p.count, percentage: p.percentage }))}
              />
            </CardContent>
          </Card>
        )}
        {tlds.length > 0 && (
          <Card>
            <CardHeader>
              <CardTitle>{t('topDomains.title')}</CardTitle>
            </CardHeader>
            <CardContent>
              <HorizontalBars
                ariaLabel={t('topDomains.title')}
                color={categoricalColor(5)}
                maxItems={8}
                items={tlds.map((d) => ({ label: `.${d.tld.replace(/^\./, '')}`, value: d.count, percentage: d.percentage }))}
              />
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
};
