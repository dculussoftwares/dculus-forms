import React, { useMemo, useState } from 'react';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import { Card, CardContent, CardHeader, CardTitle } from '@dculus/ui';
import { FileText, Hash, Type, Users, Search } from 'lucide-react';
import { FieldAnalyticsLoader } from './BaseChartComponents';
import { TextFieldAnalyticsData } from '../../../hooks/useFieldAnalytics';
import { useTranslation } from '../../../hooks/useTranslation';
import { StatTile, EmptyState, HorizontalBars, DataTableToggle } from './shared';
import { SERIES_PRIMARY, categoricalColor } from './analyticsColors';

interface TextFieldAnalyticsProps {
  data: TextFieldAnalyticsData;
  fieldLabel?: string;
  /** Raw field type ('phone_number_field', 'url_field', 'hidden_field', ...). */
  fieldType?: string;
  totalResponses: number;
  answeredResponses?: number;
  loading?: boolean;
}

/** Below this many answers a word cloud says nothing; show the answers themselves. */
const WORD_CLOUD_MIN_ANSWERS = 30;
/** Phone / URL / hidden fields report whole values (or domains), not words. */
const TOP_VALUE_TYPES = new Set(['phone_number_field', 'url_field', 'hidden_field']);

// Code-point aware, so Tamil and emoji are not split mid-character
const charCount = (value: string) => Array.from(value).length;

const WordCloud: React.FC<{ words: TextFieldAnalyticsData['wordCloud'] }> = ({ words }) => {
  const { t } = useTranslation('textFieldAnalytics');
  const shown = words.slice(0, 30);
  const weights = shown.map((w) => w.weight);
  const max = Math.max(...weights);
  const min = Math.min(...weights);
  const span = max - min;
  const norm = (w: number) => (span > 0 ? (w - min) / span : 0.5);

  return (
    <DataTableToggle
      caption={t('wordCloud.title')}
      columns={[t('wordCloud.word'), t('topWords.count')]}
      rows={shown.map((w) => [w.word, w.count])}
    >
      <ul className="flex min-h-48 flex-wrap items-center justify-center gap-x-3 gap-y-1 overflow-hidden rounded-lg bg-[var(--tf-faint)] p-4" aria-label={t('wordCloud.title')}>
        {shown.map((word, index) => (
          <li
            key={word.word}
            className="max-w-full break-all"
            style={{
              fontSize: `${Math.round(13 + norm(word.weight) * 25)}px`,
              color: categoricalColor(index),
              fontWeight: norm(word.weight) > 0.6 ? 700 : 500,
              lineHeight: 1.2,
            }}
            title={t('wordCloud.appearsTimes', { values: { word: word.word, count: word.count } })}
          >
            {word.word}
          </li>
        ))}
      </ul>
    </DataTableToggle>
  );
};

const AnswersList: React.FC<{ responses: TextFieldAnalyticsData['recentResponses'] }> = ({ responses }) => {
  const { t, locale } = useTranslation('textFieldAnalytics');
  const [query, setQuery] = useState('');
  const needle = query.trim().toLocaleLowerCase(locale);
  const filtered = needle ? responses.filter((r) => r.value.toLocaleLowerCase(locale).includes(needle)) : responses;
  const format = (iso: string) =>
    new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          {t('recentResponses.title')} ({responses.length})
        </CardTitle>
      </CardHeader>
      <CardContent>
        {responses.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">{t('recentResponses.noData')}</p>
        ) : (
          <>
            <div className="relative mb-3">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t('recentResponses.search')}
                aria-label={t('recentResponses.search')}
                className="w-full rounded-md border border-[var(--tf-border-medium)] bg-background py-2 pl-9 pr-3 text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
              />
            </div>
            {filtered.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">{t('recentResponses.noMatches')}</p>
            ) : (
              <ul className="max-h-96 space-y-2 overflow-y-auto" aria-live="polite">
                {filtered.map((response) => (
                  <li key={response.responseId} className="rounded-lg border border-[var(--tf-border-medium)] p-3">
                    <div className="mb-1 flex items-center justify-between gap-2 text-xs text-muted-foreground">
                      <span>{format(response.submittedAt)}</span>
                      <span className="flex-shrink-0">{t(charCount(response.value) === 1 ? 'recentResponses.charsOne' : 'recentResponses.chars', { values: { count: charCount(response.value) } })}</span>
                    </div>
                    <p className="whitespace-pre-wrap break-words text-sm text-primary [overflow-wrap:anywhere]">
                      {charCount(response.value) > 300 ? `${Array.from(response.value).slice(0, 300).join('')}…` : response.value}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
};

export const TextFieldAnalytics: React.FC<TextFieldAnalyticsProps> = ({
  data,
  fieldType,
  totalResponses,
  answeredResponses,
  loading,
}) => {
  const { t } = useTranslation('textFieldAnalytics');

  const lengthChartData = useMemo(
    () => (data?.lengthDistribution ?? []).map((item) => ({ range: item.range, count: item.count })),
    [data?.lengthDistribution]
  );

  if (loading) return <FieldAnalyticsLoader />;

  if (!data) {
    return <EmptyState title={t('emptyState.title')} description={t('emptyState.subtitle')} icon={<FileText className="h-6 w-6" />} />;
  }

  const type = fieldType ?? (data as { fieldType?: string }).fieldType;
  const topValues = type ? TOP_VALUE_TYPES.has(type) : false;
  const answers = answeredResponses ?? data.recentResponses.length;
  const answeredPct = totalResponses > 0 ? Math.min(100, (answers / totalResponses) * 100) : 0;
  const showCloud = !topValues && answers >= WORD_CLOUD_MIN_ANSWERS && data.wordCloud.length > 0;
  const phrases = data.commonPhrases ?? [];

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatTile
          label={t('stats.answers')}
          value={answers.toLocaleString()}
          hint={t('stats.ofResponses', { values: { total: totalResponses, percentage: answeredPct.toFixed(0) } })}
          icon={<Users className="h-4 w-4" />}
        />
        <StatTile
          label={t('stats.averageLength')}
          value={`${Math.round(data.averageLength)} ${t(Math.round(data.averageLength) === 1 ? 'stats.charsOne' : 'stats.chars')}`}
          hint={t('stats.averageLengthSubtitle')}
          icon={<Type className="h-4 w-4" />}
        />
        <StatTile label={t('stats.shortestResponse')} value={`${data.minLength} ${t(data.minLength === 1 ? 'stats.charsOne' : 'stats.chars')}`} icon={<Hash className="h-4 w-4" />} />
        <StatTile label={t('stats.longestResponse')} value={`${data.maxLength} ${t(data.maxLength === 1 ? 'stats.charsOne' : 'stats.chars')}`} icon={<Hash className="h-4 w-4" />} />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {topValues ? (
          <Card>
            <CardHeader>
              <CardTitle>{t('topValues.title')}</CardTitle>
            </CardHeader>
            <CardContent>
              {data.wordCloud.length === 0 ? (
                <p className="py-6 text-center text-sm text-muted-foreground">{t('topValues.noData')}</p>
              ) : (
                <HorizontalBars
                  ariaLabel={t('topValues.title')}
                  color={SERIES_PRIMARY}
                  maxItems={10}
                  items={data.wordCloud.map((w) => ({ label: w.word, value: w.count }))}
                />
              )}
            </CardContent>
          </Card>
        ) : showCloud ? (
          <Card>
            <CardHeader>
              <CardTitle>{t('wordCloud.mostCommon')}</CardTitle>
            </CardHeader>
            <CardContent>
              <WordCloud words={data.wordCloud} />
            </CardContent>
          </Card>
        ) : (
          <AnswersList responses={data.recentResponses} />
        )}

        <Card>
          <CardHeader>
            <CardTitle>{t('responseLength.title')}</CardTitle>
          </CardHeader>
          <CardContent>
            <div role="img" aria-label={t('responseLength.title')}>
              <ResponsiveContainer width="100%" height={280}>
                <BarChart data={lengthChartData} margin={{ top: 10, right: 20, left: 0, bottom: 10 }}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="range" tick={{ fontSize: 12 }} />
                  <YAxis allowDecimals={false} />
                  <Tooltip />
                  <Bar dataKey="count" fill={SERIES_PRIMARY} radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </CardContent>
        </Card>
      </div>

      {!topValues && phrases.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>{t('commonPhrases.title')}</CardTitle>
          </CardHeader>
          <CardContent>
            <HorizontalBars
              ariaLabel={t('commonPhrases.title')}
              color={categoricalColor(2)}
              maxItems={10}
              items={phrases.map((p) => ({ label: p.phrase, value: p.count }))}
            />
          </CardContent>
        </Card>
      )}

      {(topValues || showCloud) && <AnswersList responses={data.recentResponses} />}
    </div>
  );
};
