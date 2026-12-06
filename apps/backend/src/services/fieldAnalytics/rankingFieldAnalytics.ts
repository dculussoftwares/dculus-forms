/**
 * Ranking Field Analytics Processor
 *
 * A ranking answer is the field's options in rank order (first = best). A counts-per-option shape
 * would hide what matters, so this reports each option's average rank (1 = always first), how often
 * it was ranked first, and how many times it landed at every position. Options are listed best
 * (lowest average rank) first.
 */

import { FieldType } from '@dculus/types';
import { FieldResponse, FieldAnalyticsBase, RankingFieldAnalytics } from './types.js';

const isRanking = (value: unknown): value is string[] =>
  Array.isArray(value) && value.length > 0 && value.every((item) => typeof item === 'string');

export const processRankingFieldAnalytics = (
  fieldResponses: FieldResponse[],
  fieldId: string,
  fieldLabel: string,
  totalFormResponses: number,
  /** The field's configured options: any nobody ranked is listed last (averageRank 0 = never ranked). */
  configuredOptions?: string[]
): FieldAnalyticsBase & RankingFieldAnalytics => {
  const rankings = fieldResponses.map((r) => r.value).filter(isRanking);
  const totalResponses = rankings.length;

  // Position count is the longest ranking seen, so a field whose options changed over time still lines up
  const positions = rankings.reduce((max, ranking) => Math.max(max, ranking.length), 0);

  const stats = new Map<string, { rankSum: number; answered: number; firstPlace: number; positionCounts: number[] }>();
  for (const ranking of rankings) {
    ranking.forEach((option, index) => {
      const entry = stats.get(option) ?? {
        rankSum: 0,
        answered: 0,
        firstPlace: 0,
        positionCounts: new Array<number>(positions).fill(0),
      };
      entry.rankSum += index + 1;
      entry.answered += 1;
      if (index === 0) entry.firstPlace += 1;
      entry.positionCounts[index] += 1;
      stats.set(option, entry);
    });
  }

  const options = Array.from(stats.entries())
    .map(([option, entry]) => ({
      option,
      averageRank: entry.answered > 0 ? entry.rankSum / entry.answered : 0,
      firstPlaceCount: entry.firstPlace,
      firstPlacePercentage: totalResponses > 0 ? (entry.firstPlace / totalResponses) * 100 : 0,
      positionCounts: entry.positionCounts,
    }))
    // Best average rank first; more first-place votes, then the name, break ties so the order is stable
    .sort(
      (a, b) =>
        a.averageRank - b.averageRank || b.firstPlaceCount - a.firstPlaceCount || a.option.localeCompare(b.option)
    );

  (configuredOptions ?? []).forEach((raw) => {
    const option = String(raw).trim();
    if (!option || stats.has(option) || options.some((o) => o.option === option)) return;
    options.push({
      option,
      averageRank: 0,
      firstPlaceCount: 0,
      firstPlacePercentage: 0,
      positionCounts: new Array<number>(positions).fill(0),
    });
  });

  return {
    fieldId,
    fieldType: FieldType.RANKING_FIELD,
    fieldLabel,
    totalResponses,
    responseRate: totalFormResponses > 0 ? (totalResponses / totalFormResponses) * 100 : 0,
    lastUpdated: new Date(),
    positions,
    options,
    topOption: options.length > 0 && options[0].averageRank > 0 ? options[0].option : '',
  };
};
