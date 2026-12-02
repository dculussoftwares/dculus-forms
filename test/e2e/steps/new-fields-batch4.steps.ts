/**
 * Steps for features/new-fields-batch4.feature — Signature and Matrix fields.
 *
 * Reuses existing steps for sign-in, publish, short URL, viewer navigation, builder open, rail
 * page, field-settings save, reload, JSON dialog, viewer visibility, downstream responses page,
 * the batch 1 palette/settings/reorder/schema/submit/Excel steps and the @filter steps.
 * Everything new is phrased "batch 4", "viewer signature pad", "viewer matrix" or "matrix ..." so
 * it cannot collide with other step files. App-markup assumptions live in
 * support/newFieldsBatch4Selectors.ts.
 */

import { When, Then, type DataTable } from '@cucumber/cucumber';
import { expect } from '@playwright/test';
import type { Page } from 'playwright';
import { CustomWorld } from '../support/world';
import { attachDiagnostics } from '../support/diagnostics';
import { addFieldToPage, createFormViaGraphQL, fetchLatestResponse } from './helpers';
import {
  NF4_FILTER_OPERATOR_LABELS,
  NF4_SELECTORS,
  canvasHasInk,
  drawStroke,
} from '../support/newFieldsBatch4Selectors';
import { buildFixture } from '../support/newFieldsBatch4Fixtures';

const S = NF4_SELECTORS;

function viewer(world: CustomWorld) {
  if (!world.viewerPage) throw new Error('Viewer page is not initialized');
  return world.viewerPage;
}

function builder(world: CustomWorld) {
  if (!world.page) throw new Error('Page is not initialized');
  return world.page;
}

const splitList = (csv: string) => csv.split(',').map((s) => s.trim()).filter(Boolean);

// ─────────────────────────────────────────────────────────────────────────────
// Form creation
// ─────────────────────────────────────────────────────────────────────────────

When(
  'I create a form via GraphQL with the batch 4 fixture {string}',
  async function (this: CustomWorld, name: string) {
    await createFormViaGraphQL(this, buildFixture(name), 'E2E New Fields Batch 4');
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// Builder: palette + settings
// ─────────────────────────────────────────────────────────────────────────────

When('I add the batch 4 palette field {string}', async function (this: CustomWorld, key: string) {
  const testId = (S.palette as Record<string, string>)[key];
  if (!testId) throw new Error(`Unknown palette key "${key}". Known: ${Object.keys(S.palette).join(', ')}`);
  await addFieldToPage(this, testId);
});

When('I open the settings of the builder field {string}', async function (this: CustomWorld, fieldId: string) {
  const page = builder(this);
  const card = page.getByTestId(S.card.card(fieldId));
  await expect(card).toBeVisible({ timeout: 15_000 });
  await card.hover();
  const settingsBtn = card.locator(S.card.settingsButtonPrefix).first();
  await expect(settingsBtn).toBeVisible({ timeout: 5_000 });
  await settingsBtn.click({ force: true });
  await expect(page.getByTestId('field-settings-panel')).toBeVisible({ timeout: 15_000 });
  await page.waitForSelector(S.settings.label, { timeout: 10_000 });
});

async function setCheckbox(world: CustomWorld, wrapperTestId: string, checkboxSelector: string, desired: boolean) {
  const page = builder(world);
  const wrapper = page.getByTestId(wrapperTestId);
  await expect(wrapper).toBeVisible({ timeout: 10_000 });
  // Radix Checkbox renders a <button role="checkbox" aria-checked>
  const box = page.locator(checkboxSelector).or(wrapper.getByRole('checkbox')).first();
  const checked = (await box.getAttribute('aria-checked')) === 'true';
  if (checked !== desired) await box.click();
  await expect(box).toHaveAttribute('aria-checked', desired ? 'true' : 'false');
}

When('I turn off the signature typed-name setting', async function (this: CustomWorld) {
  await setCheckbox(this, S.settings.signatureAllowTyped, S.settings.signatureAllowTypedCheckbox, false);
});

When('I turn off the matrix require-all-rows setting', async function (this: CustomWorld) {
  await setCheckbox(this, S.settings.matrixRequireAllRows, S.settings.matrixRequireAllRowsCheckbox, false);
});

Then(
  'the matrix settings should list {int} rows and {int} columns',
  async function (this: CustomWorld, rows: number, columns: number) {
    const page = builder(this);
    await expect(page.getByTestId(S.settings.matrixRowsSection)).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('[data-testid^="matrix-row-input-"]')).toHaveCount(rows, { timeout: 10_000 });
    await expect(page.locator('[data-testid^="matrix-column-input-"]')).toHaveCount(columns, { timeout: 10_000 });
  }
);

// Row/column numbers in the feature are 1-based, the testids are 0-based
When('I set matrix row {int} to {string}', async function (this: CustomWorld, n: number, label: string) {
  const input = builder(this).getByTestId(S.settings.matrixInput('row', n - 1));
  await expect(input).toBeVisible({ timeout: 10_000 });
  await input.fill(label);
  await input.blur();
});

When('I set matrix column {int} to {string}', async function (this: CustomWorld, n: number, label: string) {
  const input = builder(this).getByTestId(S.settings.matrixInput('column', n - 1));
  await expect(input).toBeVisible({ timeout: 10_000 });
  await input.fill(label);
  await input.blur();
});

When('I add a matrix row', async function (this: CustomWorld) {
  const page = builder(this);
  const inputs = page.locator('[data-testid^="matrix-row-input-"]');
  const before = await inputs.count();
  await page.getByTestId(S.settings.matrixAdd('row')).click();
  await expect(inputs).toHaveCount(before + 1, { timeout: 10_000 });
});

When('I add a matrix column', async function (this: CustomWorld) {
  const page = builder(this);
  const inputs = page.locator('[data-testid^="matrix-column-input-"]');
  const before = await inputs.count();
  await page.getByTestId(S.settings.matrixAdd('column')).click();
  await expect(inputs).toHaveCount(before + 1, { timeout: 10_000 });
});

When('I remove matrix row {int}', async function (this: CustomWorld, n: number) {
  const page = builder(this);
  const inputs = page.locator('[data-testid^="matrix-row-input-"]');
  const before = await inputs.count();
  await page.getByTestId(S.settings.matrixRemove('row', n - 1)).click();
  await expect(inputs).toHaveCount(before - 1, { timeout: 10_000 });
});

When('I remove matrix column {int}', async function (this: CustomWorld, n: number) {
  const page = builder(this);
  const inputs = page.locator('[data-testid^="matrix-column-input-"]');
  const before = await inputs.count();
  await page.getByTestId(S.settings.matrixRemove('column', n - 1)).click();
  await expect(inputs).toHaveCount(before - 1, { timeout: 10_000 });
});

// ─────────────────────────────────────────────────────────────────────────────
// Builder: persisted schema assertions (JSON debug dialog)
// ─────────────────────────────────────────────────────────────────────────────

type Item = { id?: string; label?: string };
type SchemaField = Record<string, unknown> & { id: string; type: string; label?: string; rows?: Item[]; columns?: Item[] };

async function readPersistedFields(world: CustomWorld): Promise<SchemaField[]> {
  const jsonText = await builder(world).locator('pre code').textContent();
  if (!jsonText) throw new Error('Could not read the FormSchema JSON from the debug dialog');
  const schema = JSON.parse(jsonText) as { pages?: Array<{ fields?: SchemaField[] }> };
  return (schema.pages ?? []).flatMap((p) => p.fields ?? []);
}

const labelsOf = (items: Item[] | undefined) => (items ?? []).map((i) => i.label ?? '');

Then(
  'the persisted matrix field {string} should have rows {string} and columns {string}',
  async function (this: CustomWorld, label: string, rows: string, columns: string) {
    const fields = await readPersistedFields(this);
    const match = fields.find((f) => f.type === 'matrix_field' && f.label === label);
    expect(match, `no matrix_field labelled "${label}". Fields: ${fields.map((f) => `${f.type}:${f.label}`).join(', ')}`).toBeTruthy();
    expect(labelsOf(match?.rows)).toEqual(splitList(rows));
    expect(labelsOf(match?.columns)).toEqual(splitList(columns));
  }
);

Then(
  'the persisted schema should contain {int} {string} fields all keeping rows {string} and columns {string}',
  async function (this: CustomWorld, count: number, type: string, rows: string, columns: string) {
    const fields = (await readPersistedFields(this)).filter((f) => f.type === type);
    expect(fields, `expected ${count} ${type} fields`).toHaveLength(count);
    for (const field of fields) {
      expect(labelsOf(field.rows), `rows of "${field.id}"`).toEqual(splitList(rows));
      expect(labelsOf(field.columns), `columns of "${field.id}"`).toEqual(splitList(columns));
    }
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// Viewer: Signature pad
// ─────────────────────────────────────────────────────────────────────────────

const canvasOf = (world: CustomWorld) => viewer(world).getByTestId(S.viewer.signature.canvas);

When(
  'I draw {int} stroke(s) on the viewer signature pad',
  async function (this: CustomWorld, strokes: number) {
    const canvas = canvasOf(this);
    await expect(canvas).toBeVisible({ timeout: 10_000 });
    for (let i = 0; i < strokes; i += 1) await drawStroke(viewer(this), canvas, i);
    // The PNG is exported asynchronously (canvas.toBlob) after each stroke
    await viewer(this).waitForTimeout(500);
  }
);

When('I undo the last viewer signature stroke', async function (this: CustomWorld) {
  await viewer(this).getByTestId(S.viewer.signature.undo).click();
  await viewer(this).waitForTimeout(300);
});

When('I clear the viewer signature pad', async function (this: CustomWorld) {
  await viewer(this).getByTestId(S.viewer.signature.clear).click();
  await viewer(this).waitForTimeout(300);
});

Then('the viewer signature pad should have ink', async function (this: CustomWorld) {
  const page = viewer(this);
  await expect(page.getByTestId(S.viewer.signature.clear)).toBeEnabled({ timeout: 10_000 });
  await expect.poll(() => canvasHasInk(canvasOf(this)), { timeout: 10_000 }).toBe(true);
});

Then('the viewer signature pad should be blank', async function (this: CustomWorld) {
  const page = viewer(this);
  await expect(canvasOf(this)).toBeVisible({ timeout: 10_000 });
  await expect(page.getByTestId(S.viewer.signature.clear)).toBeDisabled({ timeout: 10_000 });
  await expect.poll(() => canvasHasInk(canvasOf(this)), { timeout: 10_000 }).toBe(false);
});

Then('the viewer should not show a signature on file', async function (this: CustomWorld) {
  await expect(viewer(this).getByTestId(S.viewer.signature.onFile)).toHaveCount(0);
});

When(
  'I switch the viewer signature pad to the {string} tab',
  async function (this: CustomWorld, tab: string) {
    const key = tab.toLowerCase();
    if (key !== 'draw' && key !== 'type') throw new Error(`Tab must be "Draw" or "Type", got "${tab}"`);
    await viewer(this)
      .getByTestId(key === 'draw' ? S.viewer.signature.tabDraw : S.viewer.signature.tabType)
      .click();
    await viewer(this).waitForTimeout(300);
  }
);

When(
  'I type {string} as the viewer signature name',
  async function (this: CustomWorld, name: string) {
    const input = viewer(this).getByTestId(S.viewer.signature.typedInput);
    await expect(input).toBeVisible({ timeout: 10_000 });
    await input.fill(name);
    // The typed name is rasterized to a PNG asynchronously
    await viewer(this).waitForTimeout(500);
  }
);

Then(
  'the viewer signature name input should contain {string}',
  async function (this: CustomWorld, expected: string) {
    const input = viewer(this).getByTestId(S.viewer.signature.typedInput);
    await expect(input).toBeVisible({ timeout: 10_000 });
    await expect(input).toHaveValue(expected, { timeout: 10_000 });
  }
);

Then('the viewer signature pad should not offer the typed-name option', async function (this: CustomWorld) {
  await expect(canvasOf(this)).toBeVisible({ timeout: 10_000 });
  await expect(viewer(this).getByTestId(S.viewer.signature.tabType)).toHaveCount(0);
  await expect(viewer(this).getByTestId(S.viewer.signature.tabDraw)).toHaveCount(0);
});

Then(
  'the stored signature answer of {string} should be one PNG storage key',
  async function (this: CustomWorld, fieldId: string) {
    // Submission is async on the server; poll until the response row is visible to the builder session
    await expect
      .poll(
        async () => {
          try {
            const { data } = await fetchLatestResponse(this);
            const value = data[fieldId];
            return Array.isArray(value) && value.length === 1 && typeof value[0] === 'string' && /\.png$/i.test(value[0]);
          } catch {
            return false;
          }
        },
        { timeout: 30_000, message: `stored answer of "${fieldId}" should be [<key>.png]` }
      )
      .toBe(true);
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// Viewer: Matrix grid
// ─────────────────────────────────────────────────────────────────────────────

// Radios are named "<row label>: <column label>" (aria-label on the native input)
const matrixRadio = (world: CustomWorld, row: string, column: string) =>
  viewer(world).getByRole('radio', { name: `${row}: ${column}`, exact: true });

const matrixRowRadios = (world: CustomWorld, row: string) =>
  viewer(world).locator(`input[type="radio"][aria-label^="${row}: "]`);

async function pickMatrixCell(page: Page, row: string, column: string) {
  const radio = page.getByRole('radio', { name: `${row}: ${column}`, exact: true });
  await expect(radio).toBeVisible({ timeout: 10_000 });
  await radio.check();
  await expect(radio).toBeChecked();
}

When(
  'I pick {string} for row {string} on the viewer matrix',
  async function (this: CustomWorld, column: string, row: string) {
    await pickMatrixCell(viewer(this), row, column);
    // Let the form state + condition evaluator re-render visibility
    await viewer(this).waitForTimeout(300);
  }
);

Then('the viewer matrix should render as a table', async function (this: CustomWorld) {
  await expect(viewer(this).getByTestId(S.viewer.matrix.table)).toBeVisible({ timeout: 10_000 });
  await expect(viewer(this).getByTestId(S.viewer.matrix.compact)).toHaveCount(0);
});

Then(
  'the viewer matrix row {string} should have {string} selected',
  async function (this: CustomWorld, row: string, column: string) {
    await expect(matrixRadio(this, row, column)).toBeChecked({ timeout: 10_000 });
    // Exactly one choice per row
    const checkedCount = await matrixRowRadios(this, row).evaluateAll(
      (nodes) => nodes.filter((n) => (n as HTMLInputElement).checked).length
    );
    expect(checkedCount, `checked choices in row "${row}"`).toBe(1);
  }
);

Then(
  'the viewer matrix row {string} should have nothing selected',
  async function (this: CustomWorld, row: string) {
    const radios = matrixRowRadios(this, row);
    await expect(radios.first()).toBeVisible({ timeout: 10_000 });
    const checkedCount = await radios.evaluateAll(
      (nodes) => nodes.filter((n) => (n as HTMLInputElement).checked).length
    );
    expect(checkedCount, `checked choices in row "${row}"`).toBe(0);
  }
);

When('I clear the viewer matrix answers', async function (this: CustomWorld) {
  await viewer(this).getByTestId(S.viewer.matrix.clear).click();
  await viewer(this).waitForTimeout(300);
});

When(
  'I focus the {string} choice of viewer matrix row {string}',
  async function (this: CustomWorld, column: string, row: string) {
    const radio = matrixRadio(this, row, column);
    await expect(radio).toBeVisible({ timeout: 10_000 });
    await radio.focus();
    await expect(radio).toBeFocused();
  }
);

When('I press the {string} key in the viewer', async function (this: CustomWorld, key: string) {
  await viewer(this).keyboard.press(key);
  await viewer(this).waitForTimeout(200);
});

Then(
  'the focused viewer control should belong to matrix row {string}',
  async function (this: CustomWorld, row: string) {
    await expect(viewer(this).locator(':focus')).toHaveAttribute('aria-label', new RegExp(`^${row}: `), {
      timeout: 10_000,
    });
  }
);

When('I resize the viewer to a phone-sized viewport', async function (this: CustomWorld) {
  await viewer(this).setViewportSize({ width: 375, height: 800 });
  await viewer(this).waitForTimeout(500);
});

Then('the viewer matrix should render in the compact layout', async function (this: CustomWorld) {
  await expect(viewer(this).getByTestId(S.viewer.matrix.compact)).toBeVisible({ timeout: 10_000 });
  await expect(viewer(this).getByTestId(S.viewer.matrix.table)).toHaveCount(0);
});

Then('the viewer page should not scroll sideways', async function (this: CustomWorld) {
  const overflow = await viewer(this).evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth
  );
  expect(overflow, 'horizontal overflow in px').toBeLessThanOrEqual(1);
});

// ─────────────────────────────────────────────────────────────────────────────
// Matrix: stored answers + submitting responses
// ─────────────────────────────────────────────────────────────────────────────

Then(
  'the stored matrix answer of {string} should map {string} to {string}',
  async function (this: CustomWorld, fieldId: string, rowId: string, columnId: string) {
    await expect
      .poll(
        async () => {
          try {
            const { data } = await fetchLatestResponse(this);
            const value = data[fieldId];
            return value && typeof value === 'object' && !Array.isArray(value)
              ? String((value as Record<string, unknown>)[rowId] ?? '')
              : '__no-answer__';
          } catch {
            return '__no-response-yet__';
          }
        },
        { timeout: 20_000 }
      )
      .toBe(columnId);
  }
);

/** Opens the viewer in a fresh context (one respondent), answers the matrix and submits. */
When(
  'I submit a matrix response with these answers:',
  async function (this: CustomWorld, table: DataTable) {
    if (!this.formShortUrl) throw new Error('Form short URL is not set');
    if (!this.browser) throw new Error('Browser is not initialized');
    const context = await this.browser.newContext({
      baseURL: this.formViewerUrl,
      viewport: { width: 1280, height: 720 },
    });
    const page = await context.newPage();
    this.viewerPage = page;
    attachDiagnostics(this, page, 'viewer');
    await page.goto(`/f/${this.formShortUrl}`);
    await expect(page.getByTestId('form-viewer-renderer')).toBeVisible({ timeout: 30_000 });

    for (const { row, column } of table.hashes()) await pickMatrixCell(page, row, column);

    await page.getByTestId(S.viewer.submitButton).click();
    await expect(page.getByTestId(S.viewer.thankYou)).toBeVisible({ timeout: 30_000 });
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// Responses: matrix filter (field / operator / row + column pickers)
// (open the modal with "I open the filter modal", apply with "I apply the filters")
// ─────────────────────────────────────────────────────────────────────────────

When(
  'I add a matrix filter on field {string} with operator {string} where row {string} is {string}',
  async function (this: CustomWorld, fieldName: string, operator: string, row: string, column: string) {
    const page = builder(this);
    const operatorLabel = NF4_FILTER_OPERATOR_LABELS[operator];
    if (!operatorLabel) {
      throw new Error(`Unknown matrix operator "${operator}". Known: ${Object.keys(NF4_FILTER_OPERATOR_LABELS).join(', ')}`);
    }

    await page.getByTestId(S.filters.addButton).click();
    await page.waitForTimeout(500);

    await page.getByTestId(S.filters.fieldSelect).last().click();
    await page.getByRole('option', { name: fieldName, exact: true }).click();
    await page.waitForTimeout(300);

    await page.getByTestId(S.filters.operatorSelect).last().click();
    await page.getByRole('option', { name: operatorLabel, exact: true }).click();
    await page.waitForTimeout(300);

    const input = page.getByTestId(S.filters.input).last();
    await expect(input).toBeVisible({ timeout: 10_000 });
    await input.getByTestId(S.filters.row).click();
    await page.getByRole('option', { name: row, exact: true }).click();
    await page.waitForTimeout(300);
    await input.getByTestId(S.filters.column).click();
    await page.getByRole('option', { name: column, exact: true }).click();
    await page.waitForTimeout(300);
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// Field analytics
// ─────────────────────────────────────────────────────────────────────────────

When('I open the field analytics for {string}', async function (this: CustomWorld, fieldId: string) {
  const page = builder(this);
  if (!this.currentFormId) throw new Error('No form created in this scenario');
  await page.goto(
    `${this.baseUrl}/dashboard/form/${this.currentFormId}/analytics?tab=fields&field=${encodeURIComponent(fieldId)}`
  );
});

Then('the matrix analytics should be visible', async function (this: CustomWorld) {
  await expect(builder(this).getByTestId(S.analytics.matrix)).toBeVisible({ timeout: 45_000 });
});

Then(
  'the matrix analytics row {string} should show {string} answered {int} times',
  async function (this: CustomWorld, rowId: string, columnLabel: string, count: number) {
    const row = builder(this).getByTestId(S.analytics.row(rowId));
    await expect(row).toBeVisible({ timeout: 15_000 });
    // Legend entry text: "<label>: <count> (<pct>%)"
    await expect(row).toContainText(new RegExp(`${columnLabel}: ${count} \\(`), { timeout: 15_000 });
  }
);
