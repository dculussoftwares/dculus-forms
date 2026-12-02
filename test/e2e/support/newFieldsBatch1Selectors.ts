/**
 * Selectors + widget helpers for the "new fields batch 1" E2E coverage
 * (URL, Time and Yes/No fields).
 *
 * Every selector that is an ASSUMPTION about app markup (i.e. not already used by an
 * existing E2E step or read directly from the component source) is declared in
 * `NF_SELECTORS` below, so it can be reconciled in one place once the implementation
 * lands. Entries marked VERIFIED were read from the current working-tree source.
 */

import type { Locator, Page } from 'playwright';
import { expect } from '@playwright/test';

export const NF_SELECTORS = {
  /** Field Library tile testids (`field-type-<slug>` — see FieldTypesPanel). ASSUMED slugs. */
  palette: {
    url: 'field-type-url',
    time: 'field-type-time',
    yesNo: 'field-type-yes-no',
  },
  /** Builder settings panel. `#field-label|hint|placeholder|required` are used by existing steps (VERIFIED). */
  settings: {
    label: '#field-label',
    hint: '#field-hint',
    placeholder: '#field-placeholder',
    required: '#field-required',
    // ASSUMED: yes/no label inputs; either testid or the FormInputField id convention `field-<name>`
    yesLabelTestId: 'yes-no-yes-label-input',
    yesLabelFallback: '#field-yesLabel',
    noLabelTestId: 'yes-no-no-label-input',
    noLabelFallback: '#field-noLabel',
    // ASSUMED: wrappers (mirror `rating-max-setting`) that hold either a text/time <input> or the
    // hour/minute <select>s of the TimeInput widget. `#field-minTime|maxTime` is the fallback.
    minTimeTestId: 'time-min-setting',
    minTimeFallback: '#field-minTime',
    maxTimeTestId: 'time-max-setting',
    maxTimeFallback: '#field-maxTime',
    // ASSUMED: ToggleGroupItems (mirror `rating-style-stars`)
    timeFormat12hTestId: 'time-format-12h',
    timeFormat24hTestId: 'time-format-24h',
  },
  /** Builder field card. testids VERIFIED in PageBuilderFieldCard / CompactCardMenu. */
  card: {
    card: (fieldId: string) => `draggable-field-${fieldId}`,
    moreActions: (fieldId: string) => `field-more-actions-${fieldId}`,
    menuItem: (action: 'move-up' | 'move-down' | 'duplicate', fieldId: string) =>
      `field-menu-${action}-${fieldId}`,
    // Non-compact cards expose icon buttons by `title` (VERIFIED)
    buttonTitle: { 'move-up': 'Move Up', 'move-down': 'Move Down', duplicate: 'Duplicate Field' },
  },
  /**
   * Viewer widgets. VERIFIED against packages/ui/src/{url,time,yes-no}-input.tsx:
   *  - URL: <input id=fieldId name=fieldId>
   *  - Time: <div role=group data-name=fieldId> with 2 selects (24h) or 3 selects (12h: hour, minute, am/pm)
   *  - Yes/No: <div role=radiogroup data-name=fieldId> with two role=radio buttons
   */
  viewer: {
    urlInput: (fieldId: string) => `input[name="${fieldId}"], input[id="${fieldId}"]`,
    group: (fieldId: string) => `[data-name="${fieldId}"]`,
    submitButton: 'viewer-submit-button', // used by existing steps
    thankYou: 'thank-you-display', // used by existing steps
    fieldError: '[role="alert"]', // ErrorMessage in FormFieldRenderer (VERIFIED)
  },
  /** Responses surface. `responses-table` is used by existing steps; the rest is ASSUMED generic markup. */
  responses: {
    table: 'responses-table',
    dialog: '[role="dialog"]',
  },
} as const;

const pad2 = (n: number) => String(n).padStart(2, '0');

/** Drive the TimeInput widget (2 or 3 selects) inside `scope` to a stored "HH:mm" (24h) value. */
export async function setTimeWidget(scope: Locator, hhmm: string): Promise<void> {
  const [h, m] = hhmm.split(':').map(Number);
  const selects = scope.locator('select');
  await expect(selects.first()).toBeVisible({ timeout: 10_000 });
  const count = await selects.count();
  if (count >= 3) {
    // 12-hour picker: hour 1-12 (unpadded), minute, am/pm
    await selects.nth(0).selectOption(String(h % 12 === 0 ? 12 : h % 12));
    await selects.nth(1).selectOption(pad2(m));
    await selects.nth(2).selectOption(h >= 12 ? 'pm' : 'am');
  } else {
    await selects.nth(0).selectOption(pad2(h));
    await selects.nth(1).selectOption(pad2(m));
  }
}

/** Read the TimeInput widget back as a stored "HH:mm" (24h) string, or '' when incomplete. */
export async function readTimeWidget(scope: Locator): Promise<string> {
  const selects = scope.locator('select');
  const count = await selects.count();
  const hourRaw = await selects.nth(0).inputValue();
  const minuteRaw = await selects.nth(1).inputValue();
  if (hourRaw === '' || minuteRaw === '') return '';
  let hour = Number(hourRaw);
  if (count >= 3) {
    const period = await selects.nth(2).inputValue();
    hour = (hour % 12) + (period === 'pm' ? 12 : 0);
  }
  return `${pad2(hour)}:${minuteRaw}`;
}

/** Locator for a builder settings input addressed by a stable key. */
export function settingInput(page: Page, key: 'label' | 'hint' | 'placeholder' | 'yesLabel' | 'noLabel'): Locator {
  const s = NF_SELECTORS.settings;
  switch (key) {
    case 'label':
      return page.locator(s.label);
    case 'hint':
      return page.locator(s.hint);
    case 'placeholder':
      return page.locator(s.placeholder);
    case 'yesLabel':
      return page.getByTestId(s.yesLabelTestId).or(page.locator(s.yesLabelFallback)).first();
    case 'noLabel':
      return page.getByTestId(s.noLabelTestId).or(page.locator(s.noLabelFallback)).first();
  }
}

/** Set the Time field's min or max in the builder settings panel (text/time input or time selects). */
export async function setTimeBound(page: Page, which: 'min' | 'max', hhmm: string): Promise<void> {
  const s = NF_SELECTORS.settings;
  const wrapper = page.getByTestId(which === 'min' ? s.minTimeTestId : s.maxTimeTestId);
  if (await wrapper.count()) {
    await expect(wrapper).toBeVisible({ timeout: 10_000 });
    const input = wrapper.locator('input').first();
    if (await input.count()) {
      await input.fill(hhmm);
      await input.blur();
    } else {
      await setTimeWidget(wrapper, hhmm);
    }
    return;
  }
  const fallback = page.locator(which === 'min' ? s.minTimeFallback : s.maxTimeFallback);
  await expect(fallback).toBeVisible({ timeout: 10_000 });
  await fallback.fill(hhmm);
  await fallback.blur();
}

/** Resolve an Excel cell (plain, hyperlink or rich text) to display text. */
export function excelCellText(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'object') {
    const v = value as { text?: unknown; richText?: Array<{ text: string }>; result?: unknown };
    if (Array.isArray(v.richText)) return v.richText.map((r) => r.text).join('');
    if (v.text !== undefined) return String(v.text);
    if (v.result !== undefined) return String(v.result);
  }
  return String(value);
}
