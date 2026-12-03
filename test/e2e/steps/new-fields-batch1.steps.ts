/**
 * Steps for features/new-fields-batch1.feature — Website URL, Time and Yes/No fields.
 *
 * Reuses existing steps for sign-in, publish, short URL, viewer navigation, builder open,
 * rail page, field-settings save, reload, JSON dialog, viewer visibility, and the responses
 * page navigation. Everything new is prefixed/phrased "new-fields" or addresses a widget by
 * field id so it cannot collide with other step files. App-markup assumptions live in
 * support/newFieldsBatch1Selectors.ts.
 */

import { When, Then, type DataTable } from '@cucumber/cucumber';
import { expect } from '@playwright/test';
import ExcelJS from 'exceljs';
import * as fs from 'fs';
import * as path from 'path';
import { CustomWorld } from '../support/world';
import { attachDiagnostics } from '../support/diagnostics';
import { addFieldToPage, createFormViaGraphQL, fetchLatestResponse, openLastFieldSettings } from './helpers';
import {
  NF_SELECTORS,
  excelCellText,
  readTimeWidget,
  setTimeBound,
  setTimeWidget,
  settingInput,
} from '../support/newFieldsBatch1Selectors';
import { buildFixture, buildTimeWindowFixture } from '../support/newFieldsBatch1Fixtures';

const S = NF_SELECTORS;

function viewer(world: CustomWorld) {
  if (!world.viewerPage) throw new Error('Viewer page is not initialized');
  return world.viewerPage;
}

function builder(world: CustomWorld) {
  if (!world.page) throw new Error('Page is not initialized');
  return world.page;
}

// ─────────────────────────────────────────────────────────────────────────────
// Form creation
// ─────────────────────────────────────────────────────────────────────────────

When(
  'I create a form via GraphQL with the new-fields fixture {string}',
  async function (this: CustomWorld, name: string) {
    await createFormViaGraphQL(this, buildFixture(name), 'E2E New Fields Batch 1');
  }
);

When(
  'I create a form via GraphQL with a time field from {string} to {string} in {string} format',
  async function (this: CustomWorld, min: string, max: string, format: string) {
    if (format !== '12h' && format !== '24h') throw new Error(`Unsupported time format "${format}"`);
    await createFormViaGraphQL(this, buildTimeWindowFixture(min, max, format), 'E2E New Fields Time Window');
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// Builder: palette + settings
// ─────────────────────────────────────────────────────────────────────────────

When(
  'I add the new-fields palette field {string}',
  async function (this: CustomWorld, key: string) {
    const testId = (S.palette as Record<string, string>)[key];
    if (!testId) throw new Error(`Unknown palette key "${key}". Known: ${Object.keys(S.palette).join(', ')}`);
    await addFieldToPage(this, testId);
  }
);

When('I open the settings of the newest field', async function (this: CustomWorld) {
  await openLastFieldSettings(this);
});

When(
  'I set the new-fields setting {string} to {string}',
  async function (this: CustomWorld, key: string, value: string) {
    const page = builder(this);
    if (!['label', 'hint', 'placeholder', 'yesLabel', 'noLabel'].includes(key)) {
      throw new Error(`Unsupported setting key "${key}"`);
    }
    const input = settingInput(page, key as Parameters<typeof settingInput>[1]);
    await expect(input).toBeVisible({ timeout: 10_000 });
    await input.fill(value);
    await input.blur();
  }
);

When('I turn on the required setting', async function (this: CustomWorld) {
  const required = builder(this).locator(S.settings.required);
  await expect(required).toBeVisible({ timeout: 10_000 });
  if (!(await required.isChecked())) await required.click();
  await expect(required).toBeChecked();
});

When(
  'I set the Time field bound {string} to {string}',
  async function (this: CustomWorld, which: string, hhmm: string) {
    if (which !== 'min' && which !== 'max') throw new Error(`Bound must be "min" or "max", got "${which}"`);
    await setTimeBound(builder(this), which, hhmm);
  }
);

When('I choose the Time field display format {string}', async function (this: CustomWorld, format: string) {
  const page = builder(this);
  const id = format === '12h' ? S.settings.timeFormat12hTestId : S.settings.timeFormat24hTestId;
  const item = page.getByTestId(id);
  await expect(item).toBeVisible({ timeout: 10_000 });
  await item.click();
});

// ─────────────────────────────────────────────────────────────────────────────
// Builder: reorder + duplicate + canvas
// ─────────────────────────────────────────────────────────────────────────────

async function runCardAction(world: CustomWorld, fieldId: string, action: 'move-up' | 'move-down' | 'duplicate') {
  const page = builder(world);
  const card = page.getByTestId(S.card.card(fieldId));
  await expect(card).toBeVisible({ timeout: 15_000 });
  // Tall Matrix cards put their toolbar under the floating "Ask AI" bar unless the card is centred first.
  // Only the tall cards (matrix, address, ranking): centring other cards changed which toolbar the click
  // lands on (broke Batch 2 duplicate).
  if (/matrix|address|ranking/.test(fieldId)) await card.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await card.hover();

  // Compact density: the "more actions" menu. Otherwise: hover icon buttons addressed by title.
  const more = page.getByTestId(S.card.moreActions(fieldId));
  if (await more.isVisible().catch(() => false)) {
    await more.click();
    await page.getByTestId(S.card.menuItem(action, fieldId)).click();
  } else {
    await card.getByTitle(S.card.buttonTitle[action], { exact: true }).click({ force: true });
  }
  // Let the store update + Y.js sync before the next action re-queries the DOM
  await page.waitForTimeout(500);
}

When('I move the builder field {string} down', async function (this: CustomWorld, fieldId: string) {
  await runCardAction(this, fieldId, 'move-down');
});

When('I duplicate the builder field {string}', async function (this: CustomWorld, fieldId: string) {
  await runCardAction(this, fieldId, 'duplicate');
});

When('I wait for the builder changes to sync', async function (this: CustomWorld) {
  // Structural edits (reorder/duplicate) have no save indicator; give Hocuspocus time to persist
  await builder(this).waitForTimeout(2500);
});

Then(
  'the builder card for {string} should show the labels {string} and {string}',
  async function (this: CustomWorld, fieldId: string, yes: string, no: string) {
    const card = builder(this).getByTestId(S.card.card(fieldId));
    await expect(card).toBeVisible({ timeout: 15_000 });
    await expect(card.getByText(yes, { exact: true }).first()).toBeVisible({ timeout: 10_000 });
    await expect(card.getByText(no, { exact: true }).first()).toBeVisible({ timeout: 10_000 });
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// Builder: persisted schema assertions (JSON debug dialog)
// ─────────────────────────────────────────────────────────────────────────────

type SchemaField = Record<string, unknown> & { id: string; type: string; label?: string };

async function readPersistedFields(world: CustomWorld): Promise<SchemaField[]> {
  const jsonText = await builder(world).locator('pre code').textContent();
  if (!jsonText) throw new Error('Could not read the FormSchema JSON from the debug dialog');
  const schema = JSON.parse(jsonText) as { pages?: Array<{ fields?: SchemaField[] }> };
  return (schema.pages ?? []).flatMap((p) => p.fields ?? []);
}

const valueAtPath = (obj: Record<string, unknown>, dotted: string): unknown =>
  dotted.split('.').reduce<unknown>((acc, key) => (acc && typeof acc === 'object' ? (acc as Record<string, unknown>)[key] : undefined), obj);

function expectFieldMatches(field: SchemaField, expected: Record<string, string>) {
  for (const [key, value] of Object.entries(expected)) {
    expect(String(valueAtPath(field, key)), `field "${field.id}" → ${key}`).toBe(value);
  }
}

Then(
  'the persisted schema should contain a {string} field labelled {string} with:',
  async function (this: CustomWorld, type: string, label: string, table: DataTable) {
    const fields = await readPersistedFields(this);
    const match = fields.find((f) => f.type === type && f.label === label);
    expect(
      match,
      `no ${type} field labelled "${label}". Fields: ${fields.map((f) => `${f.type}:${f.label}`).join(', ')}`
    ).toBeTruthy();
    expectFieldMatches(match as SchemaField, table.rowsHash());
  }
);

Then(
  'the persisted schema should contain {int} {string} fields all with:',
  async function (this: CustomWorld, count: number, type: string, table: DataTable) {
    const fields = (await readPersistedFields(this)).filter((f) => f.type === type);
    expect(fields, `expected ${count} ${type} fields`).toHaveLength(count);
    const expected = table.rowsHash();
    for (const field of fields) expectFieldMatches(field, expected);
  }
);

Then(
  'the persisted schema should list field {string} before field {string}',
  async function (this: CustomWorld, firstId: string, secondId: string) {
    const ids = (await readPersistedFields(this)).map((f) => f.id);
    const a = ids.indexOf(firstId);
    const b = ids.indexOf(secondId);
    expect(a, `"${firstId}" missing from ${ids.join(', ')}`).toBeGreaterThanOrEqual(0);
    expect(b, `"${secondId}" missing from ${ids.join(', ')}`).toBeGreaterThanOrEqual(0);
    expect(a, `expected "${firstId}" before "${secondId}" in ${ids.join(', ')}`).toBeLessThan(b);
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// Viewer: navigation with a prefill query
// ─────────────────────────────────────────────────────────────────────────────

When(
  'I open the form viewer with the prefill query {string}',
  async function (this: CustomWorld, query: string) {
    if (!this.formShortUrl) throw new Error('Form short URL is not set');
    if (!this.browser) throw new Error('Browser is not initialized');
    const context = await this.browser.newContext({
      baseURL: this.formViewerUrl,
      viewport: { width: 1280, height: 720 },
    });
    this.viewerPage = await context.newPage();
    attachDiagnostics(this, this.viewerPage, 'viewer');
    await this.viewerPage.goto(`/f/${this.formShortUrl}?${query}`);
    await this.viewerPage.waitForSelector(
      '[data-testid="form-viewer-loading"], [data-testid="form-viewer-error"], [data-testid="form-viewer-renderer"]',
      { timeout: 30_000 }
    );
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// Viewer: URL widget
// ─────────────────────────────────────────────────────────────────────────────

const urlInput = (world: CustomWorld, fieldId: string) => viewer(world).locator(S.viewer.urlInput(fieldId)).first();

When(
  'I type {string} into the viewer url field {string}',
  async function (this: CustomWorld, value: string, fieldId: string) {
    const input = urlInput(this, fieldId);
    await expect(input).toBeVisible({ timeout: 10_000 });
    await input.fill(value);
  }
);

When(
  'I type an address of {int} characters into the viewer url field {string}',
  async function (this: CustomWorld, length: number, fieldId: string) {
    const prefix = 'https://example.com/';
    const input = urlInput(this, fieldId);
    await expect(input).toBeVisible({ timeout: 10_000 });
    await input.fill(prefix + 'a'.repeat(Math.max(0, length - prefix.length)));
  }
);

When('I leave the viewer url field {string}', async function (this: CustomWorld, fieldId: string) {
  await urlInput(this, fieldId).blur();
  await viewer(this).waitForTimeout(300);
});

When('I clear the viewer url field {string}', async function (this: CustomWorld, fieldId: string) {
  const input = urlInput(this, fieldId);
  await input.fill('');
  await input.blur();
  await viewer(this).waitForTimeout(300);
});

Then(
  'the viewer url field {string} should contain {string}',
  async function (this: CustomWorld, fieldId: string, expected: string) {
    const input = urlInput(this, fieldId);
    await expect(input).toBeVisible({ timeout: 10_000 });
    // toHaveValue with a string is exact — also covers the empty-string (dropped prefill) case
    await expect(input).toHaveValue(expected, { timeout: 10_000 });
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// Viewer: Time widget
// ─────────────────────────────────────────────────────────────────────────────

const timeScope = (world: CustomWorld, fieldId: string) => viewer(world).locator(S.viewer.group(fieldId));

When(
  'I set the viewer time field {string} to {string}',
  async function (this: CustomWorld, fieldId: string, hhmm: string) {
    const scope = timeScope(this, fieldId);
    await setTimeWidget(scope, hhmm);
    // selectOption never moves focus, so a real user's focus-then-leave is simulated here:
    // the widget marks the field touched on group blur, which is what reveals its inline error.
    const lastSelect = scope.locator('select').last();
    await lastSelect.focus();
    await lastSelect.blur();
    await viewer(this).waitForTimeout(300);
  }
);

Then(
  'the viewer time field {string} should show the AM-PM control set to {string}',
  async function (this: CustomWorld, fieldId: string, expected: string) {
    // readTimeWidget reads both widget shapes, so this is what proves the 12-hour picker rendered
    const selects = timeScope(this, fieldId).locator('select');
    await expect(selects).toHaveCount(3, { timeout: 10_000 });
    const period = selects.nth(2);
    await expect(period).toBeVisible();
    await expect(period.locator('option:checked')).toHaveText(expected);
  }
);

Then(
  'the viewer time field {string} should read {string}',
  async function (this: CustomWorld, fieldId: string, expected: string) {
    const scope = timeScope(this, fieldId);
    await expect(scope).toBeVisible({ timeout: 10_000 });
    await expect.poll(() => readTimeWidget(scope), { timeout: 10_000 }).toBe(expected);
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// Viewer: Yes/No widget
// ─────────────────────────────────────────────────────────────────────────────

const yesNoScope = (world: CustomWorld, fieldId: string) => viewer(world).locator(S.viewer.group(fieldId));

Then(
  'the viewer yes-no field {string} should offer {string} and {string}',
  async function (this: CustomWorld, fieldId: string, first: string, second: string) {
    const group = yesNoScope(this, fieldId);
    await expect(group).toHaveAttribute('role', 'radiogroup', { timeout: 10_000 });
    const radios = group.getByRole('radio');
    await expect(radios).toHaveCount(2);
    await expect(radios.nth(0)).toHaveText(first);
    await expect(radios.nth(1)).toHaveText(second);
  }
);

When(
  'I choose {string} on the viewer yes-no field {string}',
  async function (this: CustomWorld, label: string, fieldId: string) {
    const group = yesNoScope(this, fieldId);
    await expect(group).toBeVisible({ timeout: 10_000 });
    await group.getByRole('radio', { name: label, exact: true }).click();
    // Let the store sync + condition evaluator re-render visibility
    await viewer(this).waitForTimeout(300);
  }
);

Then(
  'the viewer yes-no field {string} should have {string} selected',
  async function (this: CustomWorld, fieldId: string, label: string) {
    const radio = yesNoScope(this, fieldId).getByRole('radio', { name: label, exact: true });
    await expect(radio).toHaveAttribute('aria-checked', 'true', { timeout: 10_000 });
  }
);

Then(
  'the viewer yes-no field {string} should have nothing selected',
  async function (this: CustomWorld, fieldId: string) {
    const group = yesNoScope(this, fieldId);
    await expect(group).toBeVisible({ timeout: 10_000 });
    await expect(group.locator('[role="radio"][aria-checked="true"]')).toHaveCount(0);
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// Viewer: submit + outcome
// ─────────────────────────────────────────────────────────────────────────────

When('I submit the new-fields form', async function (this: CustomWorld) {
  const button = viewer(this).getByTestId(S.viewer.submitButton);
  await expect(button).toBeVisible({ timeout: 10_000 });
  await button.click();
  // Either the thank-you view replaces the form or an inline validation error appears
  await expect(
    viewer(this).getByTestId(S.viewer.thankYou).or(viewer(this).locator(S.viewer.fieldError).first())
  ).toBeVisible({ timeout: 30_000 });
});

Then('the new-fields form should be submitted', async function (this: CustomWorld) {
  await expect(viewer(this).getByTestId(S.viewer.thankYou)).toBeVisible({ timeout: 30_000 });
});

async function expectBlocked(world: CustomWorld) {
  const page = viewer(world);
  await expect(page.locator(S.viewer.fieldError).first()).toBeVisible({ timeout: 10_000 });
  await expect(page.getByTestId(S.viewer.thankYou)).toHaveCount(0);
  await expect(page.getByTestId(S.viewer.submitButton)).toBeVisible();
}

Then('the new-fields form should be blocked by a validation error', async function (this: CustomWorld) {
  await expectBlocked(this);
});

// Short form used by the Time window outline ("... should be blocked")
Then('the new-fields form should be blocked', async function (this: CustomWorld) {
  await expectBlocked(this);
});

Then(
  'the stored response value of {string} should be {string}',
  async function (this: CustomWorld, fieldId: string, expected: string) {
    // Submission is async on the server; poll until the response row is visible to the builder session
    await expect
      .poll(async () => {
        try {
          const { data } = await fetchLatestResponse(this);
          return String(data[fieldId] ?? '');
        } catch {
          return '__no-response-yet__';
        }
      }, { timeout: 20_000 })
      .toBe(expected);
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// Responses: table, detail panel, Excel export
// (navigate with the existing step "I navigate to the downstream form responses page")
// ─────────────────────────────────────────────────────────────────────────────

Then(
  'the latest response row should show {string} under {string}',
  async function (this: CustomWorld, expected: string, columnLabel: string) {
    const page = builder(this);
    const table = page.getByTestId(S.responses.table);
    await expect(table).toBeVisible({ timeout: 30_000 });
    await expect(table.locator('tbody tr').first()).toBeVisible({ timeout: 30_000 });

    const headers = await table.locator('thead tr th').allTextContents();
    const col = headers.findIndex((h) => h.includes(columnLabel));
    expect(col, `column "${columnLabel}" not found. Headers: ${headers.join(' | ')}`).toBeGreaterThanOrEqual(0);

    await expect
      .poll(async () => (await table.locator('tbody tr').first().locator('td').nth(col).textContent())?.trim() ?? '', {
        timeout: 15_000,
      })
      .toContain(expected);
  }
);

When('I open the latest response detail panel', async function (this: CustomWorld) {
  const page = builder(this);
  await page.getByTestId(S.responses.table).locator('tbody tr').first().click();
  await expect(page.locator(S.responses.dialog).first()).toBeVisible({ timeout: 15_000 });
});

Then('the response detail panel should link to {string}', async function (this: CustomWorld, href: string) {
  const dialog = builder(this).locator(S.responses.dialog).first();
  const link = dialog.locator(`a[href="${href}"]`).first();
  await expect(link).toBeVisible({ timeout: 10_000 });
  // Never a script/data link, whatever the stored value
  await expect(dialog.locator('a[href^="javascript:" i], a[href^="data:" i]')).toHaveCount(0);
});

When('I close the response detail panel', async function (this: CustomWorld) {
  const page = builder(this);
  await page.keyboard.press('Escape');
  await expect(page.locator(S.responses.dialog)).toHaveCount(0, { timeout: 10_000 });
});

Then(
  'the Excel export should have {string} under {string}',
  async function (this: CustomWorld, expected: string, columnLabel: string) {
    const page = builder(this);
    await expect(page.getByTestId(S.responses.table)).toBeVisible({ timeout: 15_000 });

    // Same export mechanics as the conditional-logic downstream feature
    const exportButton = page.getByRole('button', { name: /export/i }).filter({ hasNot: page.locator('[disabled]') }).first();
    await expect(exportButton).toBeVisible({ timeout: 15_000 });
    await exportButton.click();
    const downloadPromise = page.waitForEvent('download', { timeout: 60_000 });
    await page.getByRole('menuitem', { name: /Export as Excel/i }).click();
    const download = await downloadPromise;

    const dir = path.join(process.cwd(), 'test-results', 'e2e');
    fs.mkdirSync(dir, { recursive: true });
    const dest = path.join(dir, `export-new-fields-${Date.now()}-${Math.random().toString(36).slice(2)}.xlsx`);
    await download.saveAs(dest);

    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.readFile(dest);
    const sheet = workbook.getWorksheet(1);
    expect(sheet, 'Worksheet 1 not found in Excel export').toBeTruthy();

    let col = -1;
    sheet!.getRow(1).eachCell((cell, colNumber) => {
      if (col === -1 && excelCellText(cell.value).includes(columnLabel)) col = colNumber;
    });
    expect(col, `column "${columnLabel}" not found in export header`).toBeGreaterThan(0);
    expect(excelCellText(sheet!.getRow(2).getCell(col).value)).toBe(expected);
  }
);
