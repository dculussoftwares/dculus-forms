/**
 * Headless form-flow core (docs/card-forms-strategy.md D2/D4, §3).
 *
 * Turns a form's pages into an ordered list of "steps" the respondent moves through: one step per
 * page in classic (`multipage`) mode, one step per question card in `cards` mode. Pure TypeScript:
 * no React, no DOM, nothing is mutated.
 *
 * `index.ts` and `grid.ts` import each other, so nothing here may read `FieldType` (or any other
 * imported value) at module load; every use is inside a function.
 */
import { FieldType, type FormField, type FormPage } from './index.js';
import { buildPageTree, isLayoutField } from './grid.js';

/** Separator between page id and anchor id in a card step key. */
export const STEP_KEY_SEPARATOR = '::';

/** `multipage` = the classic one-page-per-screen flow; `cards` = one question per screen. */
export type FlowMode = 'multipage' | 'cards';

export type FlowStepKind = 'page' | 'question' | 'grid' | 'statement';

export interface FlowStep {
  /** Stable identity. Classic: the page id. Cards: `${pageId}::${anchorId}`. */
  key: string;
  /** Owning page (section) id. */
  pageId: string;
  /** Fields shown together on this step, in order (preamble rich text first, grid children after the grid). */
  fieldIds: string[];
  kind: FlowStepKind;
}

/** What conditional logic currently hides. */
export interface FlowVisibility {
  hiddenFieldIds?: ReadonlySet<string>;
  hiddenPageIds?: ReadonlySet<string>;
}

const NONE: ReadonlySet<string> = new Set<string>();

/** Key of a card step. The anchor is the question or grid id, never a rich-text block. */
export const makeStepKey = (pageId: string, anchorId: string): string =>
  `${pageId}${STEP_KEY_SEPARATOR}${anchorId}`;

/** Inverse of {@link makeStepKey}. A plain page id has no anchor. */
export const parseStepKey = (key: string): { pageId: string; anchorId?: string } => {
  const at = key.indexOf(STEP_KEY_SEPARATOR);
  if (at < 0) return { pageId: key };
  return { pageId: key.slice(0, at), anchorId: key.slice(at + STEP_KEY_SEPARATOR.length) };
};

/**
 * Same rule as the classic PageRenderer: a page whose only visible content is HIDDEN_FIELD fields
 * is stepped over. Pages without a hidden-type field are never affected (even empty ones).
 */
const showsNothingButHiddenFields = (
  page: FormPage,
  hiddenFieldIds: ReadonlySet<string>
): boolean => {
  let hasHiddenField = false;
  for (const field of page.fields ?? []) {
    if (field.deleted || isLayoutField(field)) continue;
    if (field.type === FieldType.HIDDEN_FIELD) hasHiddenField = true;
    else if (!hiddenFieldIds.has(field.id)) return false;
  }
  return hasHiddenField;
};

const isRichText = (field: FormField): boolean => field.type === FieldType.RICH_TEXT_FIELD;
const isHiddenType = (field: FormField): boolean => field.type === FieldType.HIDDEN_FIELD;
const isAnswerable = (field: FormField): boolean =>
  !field.deleted && !isLayoutField(field) && !isRichText(field) && !isHiddenType(field);

const buildCardSteps = (page: FormPage, hiddenFieldIds: ReadonlySet<string>): FlowStep[] => {
  const steps: FlowStep[] = [];
  let preamble: string[] = [];

  const flushStatement = () => {
    if (preamble.length === 0) return;
    steps.push({
      key: makeStepKey(page.id, preamble[0]),
      pageId: page.id,
      fieldIds: preamble,
      kind: 'statement',
    });
    preamble = [];
  };

  for (const node of buildPageTree(page.fields ?? [])) {
    if (node.kind === 'grid') {
      if (hiddenFieldIds.has(node.grid.id)) continue;
      const children = node.columns
        .flatMap((column) => column.fields)
        .filter((child) => !hiddenFieldIds.has(child.id));
      if (!children.some(isAnswerable)) continue;
      steps.push({
        key: makeStepKey(page.id, node.grid.id),
        pageId: page.id,
        fieldIds: [...preamble, node.grid.id, ...children.map((child) => child.id)],
        kind: 'grid',
      });
      preamble = [];
      continue;
    }

    const field = node.field;
    if (hiddenFieldIds.has(field.id) || isHiddenType(field)) continue;
    if (isRichText(field)) {
      preamble.push(field.id);
      continue;
    }
    steps.push({
      key: makeStepKey(page.id, field.id),
      pageId: page.id,
      fieldIds: [...preamble, field.id],
      kind: 'question',
    });
    preamble = [];
  }
  flushStatement();
  return steps;
};

/**
 * Ordered steps for a form.
 *
 * - `multipage`: one step per page, dropping hidden pages and pages that show nothing but hidden-type
 *   fields (identical to the classic renderer).
 * - `cards`: one step per top-level question, one per grid (with its children), plus statement steps
 *   for rich text that precedes no question. See docs/card-forms-strategy.md §3.1.
 */
export function buildFlowSteps(
  pages: FormPage[],
  mode: FlowMode,
  visibility: FlowVisibility = {}
): FlowStep[] {
  const hiddenFieldIds = visibility.hiddenFieldIds ?? NONE;
  const hiddenPageIds = visibility.hiddenPageIds ?? NONE;
  const steps: FlowStep[] = [];

  for (const page of pages) {
    if (hiddenPageIds.has(page.id)) continue;
    if (mode === 'multipage') {
      if (showsNothingButHiddenFields(page, hiddenFieldIds)) continue;
      steps.push({
        key: page.id,
        pageId: page.id,
        fieldIds: (page.fields ?? []).map((field) => field.id),
        kind: 'page',
      });
    } else {
      steps.push(...buildCardSteps(page, hiddenFieldIds));
    }
  }
  return steps;
}

/**
 * Where the respondent lands after logic changed the visible steps. Follows the intended step if it
 * is still visible; otherwise falls back to the nearest previous visible step (never strands them).
 *
 * @param allSteps the full order computed with no visibility
 * @param pages when given, a key missing from both lists is still placed correctly. Card mode needs
 *   this: a statement step only exists while logic hides the question after its rich text, so its key
 *   is not in `allSteps`. The respondent then moves to the visible step that now shows that rich
 *   text, or else is placed by the anchor's page and field order.
 */
export function reconcileStepIndex(
  visibleSteps: FlowStep[],
  allSteps: FlowStep[],
  intendedKey: string | undefined,
  pages?: FormPage[]
): number {
  if (visibleSteps.length === 0 || intendedKey === undefined) return 0;
  const visibleIndex = visibleSteps.findIndex((step) => step.key === intendedKey);
  if (visibleIndex >= 0) return visibleIndex;

  if (pages) {
    const { anchorId } = parseStepKey(intendedKey);
    if (anchorId !== undefined) {
      const holder = visibleSteps.findIndex((step) => step.fieldIds.includes(anchorId));
      if (holder >= 0) return holder;
    }
    // Rank every step by page and field order, so steps absent from `allSteps` (card statements)
    // are placed correctly on both sides of the comparison
    const rank = stepRanker(pages);
    const intendedRank = rank(intendedKey);
    for (let i = visibleSteps.length - 1; i >= 0; i--) {
      if (rank(visibleSteps[i].key) <= intendedRank) return i;
    }
    return 0;
  }

  const position = allSteps.findIndex((step) => step.key === intendedKey);
  for (let i = visibleSteps.length - 1; i >= 0; i--) {
    const visiblePosition = allSteps.findIndex((step) => step.key === visibleSteps[i].key);
    if (visiblePosition <= position) return i;
  }
  return 0;
}

/**
 * Orders any step key (visible or not) by its page, then by its anchor's position in that page.
 * A page key (no anchor) sorts before the page's fields; an unknown page sorts first.
 */
const stepRanker = (pages: FormPage[]) => {
  const pageIndex = new Map(pages.map((page, index) => [page.id, index]));
  const fieldIndex = new Map<string, number>();
  for (const page of pages) {
    (page.fields ?? []).forEach((field, index) => fieldIndex.set(`${page.id}\u0000${field.id}`, index));
  }
  return (key: string): number => {
    const { pageId, anchorId } = parseStepKey(key);
    const pIndex = pageIndex.get(pageId);
    if (pIndex === undefined) return -1;
    const fIndex = anchorId === undefined ? -1 : fieldIndex.get(`${pageId}\u0000${anchorId}`) ?? -1;
    // Pages hold far fewer than a million fields, so this keeps page order first
    return pIndex * 1_000_000 + fIndex + 1;
  };
};

/**
 * Turns a saved position (a page id or a step key; the owner may have switched modes since) into a
 * key valid for `mode`, or `undefined` when it can't be mapped.
 */
export function resolveResumeKey(
  pages: FormPage[],
  mode: FlowMode,
  savedKey: string | null | undefined
): string | undefined {
  if (!savedKey) return undefined;
  const allSteps = buildFlowSteps(pages, mode);
  if (allSteps.some((step) => step.key === savedKey)) return savedKey;

  const { pageId } = parseStepKey(savedKey);
  const pageIndex = pages.findIndex((page) => page.id === pageId);
  if (pageIndex < 0) return undefined;

  // The page's first step, or the next page's when it has none (e.g. a page of only hidden fields)
  for (let i = pageIndex; i < pages.length; i++) {
    const first = allSteps.find((step) => step.pageId === pages[i].id);
    if (first) return first.key;
  }
  return undefined;
}

/**
 * Progress over visible steps. Statement steps are not questions: they are not counted in `total`,
 * and sit at the position of the last question before them (0 if none).
 */
export function stepProgress(
  visibleSteps: FlowStep[],
  index: number
): { position: number; total: number; percent: number } {
  const total = visibleSteps.filter((step) => step.kind !== 'statement').length;
  let position = 0;
  const last = Math.min(index, visibleSteps.length - 1);
  for (let i = 0; i <= last; i++) {
    if (visibleSteps[i].kind !== 'statement') position++;
  }
  return { position, total, percent: total ? Math.round((position / total) * 100) : 0 };
}

/**
 * First answerable field, in step order, that `isFieldInvalid` rejects. Rich text, grid containers,
 * hidden-type and deleted fields are never passed to the callback.
 *
 * Deviation from the strategy sketch: takes `pages` first, because field types are needed to tell
 * answerable fields from layout/rich-text ids and steps only carry ids.
 */
export function findFirstInvalidStep(
  pages: FormPage[],
  steps: FlowStep[],
  isFieldInvalid: (pageId: string, fieldId: string) => boolean
): { stepKey: string; fieldId: string } | null {
  const answerable = new Map<string, Set<string>>();
  for (const page of pages) {
    answerable.set(
      page.id,
      new Set((page.fields ?? []).filter(isAnswerable).map((field) => field.id))
    );
  }
  for (const step of steps) {
    const ids = answerable.get(step.pageId);
    if (!ids) continue;
    for (const fieldId of step.fieldIds) {
      if (ids.has(fieldId) && isFieldInvalid(step.pageId, fieldId)) {
        return { stepKey: step.key, fieldId };
      }
    }
  }
  return null;
}
