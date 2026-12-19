/**
 * Text Field Analytics Processor
 *
 * Processes analytics for TEXT_INPUT_FIELD and TEXT_AREA_FIELD types.
 */

import { FieldType } from '@dculus/types';
import { FieldResponse, FieldAnalyticsBase, TextFieldAnalytics } from './types.js';

/** Words longer than this are noise (pasted tokens, URLs); they never enter the word cloud or phrases. */
export const MAX_WORD_LENGTH = 40;

/** How a text-shaped answer is summarised; "text" is free text, the rest count whole values. */
export type TextAnalyticsKind = 'text' | 'url' | 'phone' | 'hidden';

/** Length in code points, so emoji and astral characters count as one. */
const codePointLength = (text: string): number => Array.from(text).length;

/**
 * Lowercase and split into words (Unicode aware: Tamil, CJK, accents). Apostrophes inside a word are
 * dropped ("don't" -> "dont"); every other punctuation mark separates words, so
 * `onerror=console.log("x")` becomes "onerror", "console", "log", "x" instead of one mangled token.
 */
const tokenize = (text: string): string[] =>
  text
    .toLowerCase()
    .replace(/(?<=[\p{L}\p{N}\p{M}])['\u2019](?=[\p{L}\p{N}\p{M}])/gu, '')
    .replace(/[^\p{L}\p{N}\p{M}\s]/gu, ' ')
    .split(/\s+/)
    .filter(word => codePointLength(word) > 2 && codePointLength(word) <= MAX_WORD_LENGTH);

/** The host of a URL answer, without "www."; falls back to the trimmed text when it cannot be parsed. */
const domainOf = (value: string): string => {
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(value) ? value : `https://${value}`;
  try {
    const host = new URL(withScheme).hostname.toLowerCase().replace(/^www\./, '');
    return host || value.toLowerCase();
  } catch {
    return value.toLowerCase();
  }
};

/** "+91 98765 43210" -> "+91": the international prefix; numbers without one are grouped as "No country code". */
const phonePrefixOf = (value: string): string => {
  const compact = value.replace(/[\s().-]/g, '');
  const match = /^\+(\d{1,3})/.exec(compact);
  if (!match) return 'No country code';
  // E.164 country codes are 1-3 digits and prefix-free; take the first up-to-3 digits, preferring well-known 1/2-digit codes
  const digits = match[1];
  const known1 = ['1', '7'];
  if (known1.includes(digits[0])) return `+${digits[0]}`;
  const two = new Set(['20', '27', '30', '31', '32', '33', '34', '36', '39', '40', '41', '43', '44', '45', '46', '47', '48', '49', '51', '52', '53', '54', '55', '56', '57', '58', '60', '61', '62', '63', '64', '65', '66', '81', '82', '84', '86', '90', '91', '92', '93', '94', '95', '98']);
  if (digits.length >= 2 && two.has(digits.slice(0, 2))) return `+${digits.slice(0, 2)}`;
  return `+${digits}`;
};

/**
 * Process text field analytics (TextInput, TextArea). With kind "url" / "phone" / "hidden" the word
 * cloud holds the most frequent domains / country-code prefixes / whole values instead of words
 * (same GraphQL shape; nothing is stripped or lowercased away from the value itself).
 */
export const processTextFieldAnalytics = (
  fieldResponses: FieldResponse[],
  fieldId: string,
  fieldLabel: string,
  totalFormResponses: number,
  kind: TextAnalyticsKind = 'text'
): FieldAnalyticsBase & TextFieldAnalytics => {
  // Whitespace-only answers are not answers
  const answered = fieldResponses
    .map(r => ({ response: r, text: String(r.value ?? '').trim() }))
    .filter(entry => entry.text.length > 0);
  const values = answered.map(entry => entry.text);
  const lengths = values.map(codePointLength);

  // Basic statistics
  const totalResponses = answered.length;
  const averageLength = lengths.length > 0 ? lengths.reduce((a, b) => a + b, 0) / lengths.length : 0;
  const minLength = lengths.length > 0 ? lengths.reduce((a, b) => Math.min(a, b), Infinity) : 0;
  const maxLength = lengths.length > 0 ? lengths.reduce((a, b) => Math.max(a, b), 0) : 0;

  // Word frequency analysis
  const wordMap = new Map<string, number>();
  const phraseMap = new Map<string, number>();
  const bump = (map: Map<string, number>, key: string) => map.set(key, (map.get(key) || 0) + 1);

  if (kind === 'text') {
    values.forEach(text => {
      const words = tokenize(text);
      words.forEach(word => bump(wordMap, word));

      // Phrase analysis (2-word combinations)
      for (let i = 0; i < words.length - 1; i++) {
        const phrase = words.slice(i, i + 2).join(' ');
        if (codePointLength(phrase) > 5) bump(phraseMap, phrase);
      }
    });
  } else {
    values.forEach(text => {
      const key = kind === 'url' ? domainOf(text) : kind === 'phone' ? phonePrefixOf(text) : text;
      // Over-long values (a pasted blob in a hidden field) are not useful buckets
      if (codePointLength(key) <= MAX_WORD_LENGTH) bump(wordMap, key);
    });
  }

  // Sort and limit word cloud
  const maxWordCount = Math.max(1, ...wordMap.values());
  const wordCloud = Array.from(wordMap.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 50)
    .map(([word, count]) => ({
      word,
      count,
      weight: count / maxWordCount,
    }));

  const commonPhrases = Array.from(phraseMap.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 20)
    .map(([phrase, count]) => ({ phrase, count }));

  // Length distribution
  const lengthRanges = [
    { min: 0, max: 10, label: '0-10' },
    { min: 11, max: 25, label: '11-25' },
    { min: 26, max: 50, label: '26-50' },
    { min: 51, max: 100, label: '51-100' },
    { min: 101, max: 200, label: '101-200' },
    { min: 201, max: Infinity, label: '200+' },
  ];

  const lengthDistribution = lengthRanges.map(range => ({
    range: range.label,
    count: lengths.filter(len => len >= range.min && len <= range.max).length,
  }));

  // Recent responses (last 10)
  const recentResponses = answered
    .slice(0, 10)
    .map(({ response: r, text }) => ({
      value: text,
      submittedAt: r.submittedAt,
      responseId: r.responseId,
    }));

  return {
    fieldId,
    fieldType: FieldType.TEXT_INPUT_FIELD, // Will be overridden by caller
    fieldLabel,
    totalResponses,
    responseRate: totalFormResponses > 0 ? (totalResponses / totalFormResponses) * 100 : 0,
    lastUpdated: new Date(),
    averageLength: Math.round(averageLength * 100) / 100,
    minLength,
    maxLength,
    wordCloud,
    lengthDistribution,
    commonPhrases,
    recentResponses,
  };
};
