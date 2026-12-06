/**
 * Selection Field Analytics Processor
 *
 * Processes analytics for SELECT_FIELD and RADIO_FIELD types.
 */

import { FieldType } from '@dculus/types';
import { FieldResponse, FieldAnalyticsBase, SelectionFieldAnalytics, REMOVED_OPTIONS_LABEL } from './types.js';

/**
 * Process selection field analytics (Select, Radio)
 */
export const processSelectionFieldAnalytics = (
  fieldResponses: FieldResponse[],
  fieldId: string,
  fieldLabel: string,
  totalFormResponses: number,
  /**
   * The field's configured options. When given, every option is listed (zero counts included, in
   * the configured order for ties) and answers for options that no longer exist are grouped under
   * REMOVED_OPTIONS_LABEL. Omit it for derived buckets (time, yes/no, address, signature).
   */
  configuredOptions?: string[]
): FieldAnalyticsBase & SelectionFieldAnalytics => {
  const configured = configuredOptions && configuredOptions.length > 0
    ? Array.from(new Set(configuredOptions.map(o => String(o).trim()).filter(o => o.length > 0)))
    : null;
  const configuredSet = configured ? new Set(configured) : null;
  const bucketOf = (value: string): string =>
    configuredSet && !configuredSet.has(value) ? REMOVED_OPTIONS_LABEL : value;

  const values = fieldResponses
    .map(r => String(r.value || '').trim())
    .filter(v => v.length > 0)
    .map(bucketOf);
  const totalResponses = values.length;

  // Count option frequencies
  const optionCounts = new Map<string, number>();
  values.forEach(value => {
    optionCounts.set(value, (optionCounts.get(value) || 0) + 1);
  });

  // Create options array
  if (configured) {
    // List every configured option, even with no answers
    configured.forEach(option => {
      if (!optionCounts.has(option)) optionCounts.set(option, 0);
    });
  }
  const removedCount = optionCounts.get(REMOVED_OPTIONS_LABEL);
  if (configured && removedCount !== undefined) optionCounts.delete(REMOVED_OPTIONS_LABEL);

  // Array.sort is stable, so ties keep the configured (or first-seen) order
  const options = Array.from(optionCounts.entries())
    .map(([option, count]) => ({
      option,
      count,
      percentage: totalResponses > 0 ? (count / totalResponses) * 100 : 0,
    }))
    .sort((a, b) => b.count - a.count);
  if (configured && removedCount) {
    options.push({
      option: REMOVED_OPTIONS_LABEL,
      count: removedCount,
      percentage: (removedCount / totalResponses) * 100,
    });
  }

  // Top option (only an option somebody picked)
  const topOption = options.length > 0 && options[0].count > 0 ? options[0].option : '';

  // Response distribution analysis
  const getDistributionType = (): 'even' | 'concentrated' | 'polarized' => {
    const chosen = options.filter(o => o.count > 0).length;
    if (chosen <= 1) return 'concentrated';

    const maxPercentage = options[0]?.percentage || 0;
    const averagePercentage = 100 / chosen;

    if (maxPercentage > 70) return 'concentrated';
    if (maxPercentage < averagePercentage * 1.5) return 'even';
    return 'polarized';
  };

  // Trend analysis (group by date)
  const trendMap = new Map<string, Map<string, number>>();
  fieldResponses.forEach(response => {
    const trimmed = String(response.value || '').trim();
    const value = trimmed.length > 0 ? bucketOf(trimmed) : '';
    if (value.length > 0) {
      const dateKey = response.submittedAt.toISOString().split('T')[0];
      if (!trendMap.has(dateKey)) {
        trendMap.set(dateKey, new Map());
      }
      const dayMap = trendMap.get(dateKey)!;
      dayMap.set(value, (dayMap.get(value) || 0) + 1);
    }
  });

  const trend = Array.from(trendMap.entries())
    .map(([date, optionMap]) => ({
      date,
      options: Array.from(optionMap.entries()).map(([option, count]) => ({ option, count })),
    }))
    .sort((a, b) => a.date.localeCompare(b.date));

  return {
    fieldId,
    fieldType: FieldType.SELECT_FIELD, // Will be overridden by caller
    fieldLabel,
    totalResponses,
    responseRate: totalFormResponses > 0 ? (totalResponses / totalFormResponses) * 100 : 0,
    lastUpdated: new Date(),
    options,
    trend,
    topOption,
    responseDistribution: getDistributionType(),
  };
};
