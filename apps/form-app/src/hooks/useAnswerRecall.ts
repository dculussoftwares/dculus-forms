import { useCallback, useMemo } from 'react';
import {
  findRecallIssues,
  getRecallSourceFields,
  resolveLabelForDisplay,
  type FormPage,
  type RecallIssue,
  type RecallLocation,
} from '@dculus/types';
import type { RecallFieldOption, RecallPillInfo } from '@dculus/ui';
import { useFormBuilderStore } from '../store/useFormBuilderStore';
import { useTranslation } from './useTranslation';

export interface AnswerRecallBinding {
  /** Earlier fields the "@" picker offers. */
  options: RecallFieldOption[];
  /** Pill text for any token, and whether it is a problem. */
  describe: (fieldId: string) => RecallPillInfo;
  /** Problems in a piece of text at this location (deleted, later, self, unsupported). */
  issuesOf: (text: string | null | undefined) => RecallIssue[];
  /** A sentence explaining an issue, for the warning under the input. */
  describeIssue: (issue: RecallIssue) => string;
  /** Text with tokens shown as "[Field label]", for plain-text surfaces. */
  readable: (text: string | null | undefined) => string;
}

const locationFromKey = (key: string): RecallLocation | null => {
  if (key === 'intro') return { kind: 'intro' };
  if (key.startsWith('field:')) return { kind: 'field', fieldId: key.slice('field:'.length) };
  if (key.startsWith('page:')) return { kind: 'page', pageId: key.slice('page:'.length) };
  return null;
};

const EMPTY_PAGES: FormPage[] = [];

/** Recall support for one place in the builder: a field's texts, a page title or the intro. */
export const useAnswerRecall = (
  location: RecallLocation | null,
  pagesOverride?: FormPage[],
  enabled = true
): AnswerRecallBinding => {
  const hasPagesOverride = pagesOverride !== undefined;
  const selectPages = useCallback(
    (state: { pages: FormPage[] }) =>
      enabled && !hasPagesOverride ? state.pages : EMPTY_PAGES,
    [enabled, hasPagesOverride]
  );
  const storePages = useFormBuilderStore(selectPages);
  const pages = enabled ? pagesOverride ?? storePages : EMPTY_PAGES;
  const { t } = useTranslation('answerRecall');
  const schema = useMemo(() => ({ pages }), [pages]);

  // Callers pass a fresh object each render; the key keeps memoised values stable
  const locationKey = location
    ? location.kind === 'field'
      ? `field:${location.fieldId}`
      : location.kind === 'page'
        ? `page:${location.pageId}`
        : 'intro'
    : '';
  const stableLocation = useMemo(() => locationFromKey(locationKey), [locationKey]);

  const labelOf = useCallback(
    (label: unknown): string => {
      const readable =
        typeof label === 'string' ? resolveLabelForDisplay(label, schema, t('untitled')).trim() : '';
      return readable || t('untitled');
    },
    [schema, t]
  );

  const fieldsById = useMemo(() => {
    const map = new Map<string, { label: string; deleted: boolean }>();
    for (const page of pages) {
      for (const field of page.fields ?? []) {
        const existing = map.get(field.id);
        if (existing && !existing.deleted) continue;
        map.set(field.id, { label: labelOf((field as { label?: unknown }).label), deleted: Boolean(field.deleted) });
      }
    }
    return map;
  }, [pages, labelOf]);

  const options = useMemo<RecallFieldOption[]>(
    () =>
      stableLocation
        ? getRecallSourceFields(schema, stableLocation).map((field) => ({
            fieldId: field.id,
            label: labelOf((field as { label?: unknown }).label),
          }))
        : [],
    [schema, stableLocation, labelOf]
  );

  const allowed = useMemo(() => new Set(options.map((option) => option.fieldId)), [options]);

  const describe = useCallback(
    (fieldId: string): RecallPillInfo => {
      const field = fieldsById.get(fieldId);
      if (!field) return { label: t('missingField'), broken: true };
      return { label: field.label, broken: field.deleted || !allowed.has(fieldId) };
    },
    [fieldsById, allowed, t]
  );

  const issuesOf = useCallback(
    (text: string | null | undefined) => (stableLocation ? findRecallIssues(text, schema, stableLocation) : []),
    [schema, stableLocation]
  );

  const describeIssue = useCallback(
    (issue: RecallIssue) =>
      t(`issues.${issue.kind}`, { values: { label: fieldsById.get(issue.fieldId)?.label ?? t('missingField') } }),
    [fieldsById, t]
  );

  const readable = useCallback(
    (text: string | null | undefined) => resolveLabelForDisplay(text, schema, t('untitled')),
    [schema, t]
  );

  return { options, describe, issuesOf, describeIssue, readable };
};
