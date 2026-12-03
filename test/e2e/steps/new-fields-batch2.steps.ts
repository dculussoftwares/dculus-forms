/**
 * Steps for features/new-fields-batch2.feature — Slider and Image choice fields.
 *
 * Reuses the Batch 1 / existing steps for sign-in, publish, short URL, viewer navigation,
 * builder open, rail page, settings save, reload, JSON tab, persisted-schema assertions
 * ("the persisted schema should ..."), reorder/duplicate, submit/outcome, stored response
 * value, responses table and prefill navigation. Everything defined here is phrased with
 * "batch 2", "slider" or "image choice" so it cannot collide with other step files.
 * App-markup assumptions live in support/newFieldsBatch2Selectors.ts.
 */

import { When, Then } from '@cucumber/cucumber';
import { expect } from '@playwright/test';
import ExcelJS from 'exceljs';
import * as fs from 'fs';
import * as path from 'path';
import { CustomWorld } from '../support/world';
import { addFieldToPage, createFormViaGraphQL } from './helpers';
import {
  NF2_SELECTORS,
  ensureOptionImageFixture,
  type SliderSettingKey,
} from '../support/newFieldsBatch2Selectors';
import { buildFixture } from '../support/newFieldsBatch2Fixtures';
import { excelCellText } from '../support/newFieldsBatch1Selectors';

const S = NF2_SELECTORS;

function viewer(world: CustomWorld) {
  if (!world.viewerPage) throw new Error('Viewer page is not initialized');
  return world.viewerPage;
}

function builder(world: CustomWorld) {
  if (!world.page) throw new Error('Page is not initialized');
  return world.page;
}

// ─────────────────────────────────────────────────────────────────────────────
// Form creation + palette
// ─────────────────────────────────────────────────────────────────────────────

When(
  'I create a form via GraphQL with the batch 2 fixture {string}',
  async function (this: CustomWorld, name: string) {
    await createFormViaGraphQL(this, buildFixture(name), 'E2E New Fields Batch 2');
  }
);

When('I add the batch 2 palette field {string}', async function (this: CustomWorld, key: string) {
  const testId = (S.palette as Record<string, string>)[key];
  if (!testId) throw new Error(`Unknown palette key "${key}". Known: ${Object.keys(S.palette).join(', ')}`);
  await addFieldToPage(this, testId);
});

// ─────────────────────────────────────────────────────────────────────────────
// Builder: Slider settings
// ─────────────────────────────────────────────────────────────────────────────

When(
  'I set the slider setting {string} to {string}',
  async function (this: CustomWorld, key: string, value: string) {
    const testId = (S.settings.slider as Record<string, string>)[key];
    if (!testId || key === 'showValue') {
      throw new Error(`Unsupported slider setting "${key}". Known: min, max, step, default, lowLabel, highLabel`);
    }
    const input = builder(this).getByTestId(testId).locator('input').first();
    await expect(input).toBeVisible({ timeout: 10_000 });
    await input.fill(value);
    await input.blur();
  }
);

When('I turn the slider show-value setting {string}', async function (this: CustomWorld, state: string) {
  if (state !== 'on' && state !== 'off') throw new Error(`State must be "on" or "off", got "${state}"`);
  const toggle = builder(this).getByTestId(S.settings.slider.showValue).getByRole('switch');
  await expect(toggle).toBeVisible({ timeout: 10_000 });
  if (((await toggle.getAttribute('aria-checked')) === 'true') !== (state === 'on')) await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked', state === 'on' ? 'true' : 'false');
});

// ─────────────────────────────────────────────────────────────────────────────
// Builder: Image choice settings
// ─────────────────────────────────────────────────────────────────────────────

When(
  'I set the image choice option {int} label to {string}',
  async function (this: CustomWorld, index: number, label: string) {
    const input = builder(this).getByTestId(S.settings.imageChoice.optionLabel(index));
    await expect(input).toBeVisible({ timeout: 10_000 });
    await input.fill(label);
    await input.blur();
  }
);

When('I add an image choice option', async function (this: CustomWorld) {
  const page = builder(this);
  const rows = page.locator('[data-testid^="image-choice-option-"]:not([data-testid^="image-choice-option-label-"])');
  const before = await rows.count();
  await page.getByTestId(S.settings.imageChoice.addOption).click();
  await expect(rows).toHaveCount(before + 1, { timeout: 10_000 });
});

When('I remove image choice option {int}', async function (this: CustomWorld, index: number) {
  await builder(this).getByTestId(S.settings.imageChoice.removeOption(index)).click();
});

When('I open the settings of the builder field {string}', async function (this: CustomWorld, fieldId: string) {
  const page = builder(this);
  const card = page.getByTestId(`draggable-field-${fieldId}`);
  await expect(card).toBeVisible({ timeout: 15_000 });
  await card.hover();
  const settingsBtn = card.locator('[data-testid^="field-settings-button-"]');
  await expect(settingsBtn).toBeVisible({ timeout: 5_000 });
  await settingsBtn.click({ force: true });
  if (!(await page.getByTestId('field-settings-panel').isVisible({ timeout: 3_000 }).catch(() => false))) {
    await card.click({ position: { x: 10, y: 10 } });
  }
  await expect(page.getByTestId('field-settings-panel')).toBeVisible({ timeout: 15_000 });
  await page.waitForSelector('#field-label', { timeout: 10_000 });
});

When('I turn the image choice multiple setting {string}', async function (this: CustomWorld, state: string) {
  if (state !== 'on' && state !== 'off') throw new Error(`State must be "on" or "off", got "${state}"`);
  const toggle = builder(this).getByTestId(S.settings.imageChoice.multiple).getByRole('switch');
  await expect(toggle).toBeVisible({ timeout: 10_000 });
  if (((await toggle.getAttribute('aria-checked')) === 'true') !== (state === 'on')) await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked', state === 'on' ? 'true' : 'false');
});

When(
  'I upload the fixture image to image choice option {int}',
  async function (this: CustomWorld, index: number) {
    const page = builder(this);
    const file = ensureOptionImageFixture();
    const upload = page.getByTestId(S.settings.imageChoice.upload(index));
    await expect(upload).toBeEnabled({ timeout: 10_000 });
    // The button opens the OS file chooser via a hidden <input type=file>; answer it like a user would
    const chooserPromise = page.waitForEvent('filechooser', { timeout: 10_000 });
    await upload.click();
    const chooser = await chooserPromise;
    await chooser.setFiles(file);
  }
);

Then(
  'image choice option {int} should show an uploaded image',
  async function (this: CustomWorld, index: number) {
    const row = builder(this).getByTestId(S.settings.imageChoice.option(index));
    // The remove button only exists once an address is stored; the thumbnail <img> carries it
    await expect(builder(this).getByTestId(S.settings.imageChoice.removeImage(index))).toBeVisible({ timeout: 30_000 });
    await expect(row.locator('img')).toHaveAttribute('src', /^https?:\/\//, { timeout: 10_000 });
  }
);

When('I remove the image of image choice option {int}', async function (this: CustomWorld, index: number) {
  await builder(this).getByTestId(S.settings.imageChoice.removeImage(index)).click();
  await expect(builder(this).getByTestId(S.settings.imageChoice.removeImage(index))).toHaveCount(0, { timeout: 10_000 });
});

Then(
  'the persisted schema should have an https image url for option {int} of the {string} field labelled {string}',
  async function (this: CustomWorld, index: number, type: string, label: string) {
    const jsonText = await builder(this).locator('pre code').textContent();
    if (!jsonText) throw new Error('Could not read the FormSchema JSON from the debug dialog');
    const schema = JSON.parse(jsonText) as { pages?: Array<{ fields?: Array<Record<string, unknown>> }> };
    const field = (schema.pages ?? []).flatMap((p) => p.fields ?? []).find((f) => f.type === type && f.label === label);
    expect(field, `no ${type} field labelled "${label}"`).toBeTruthy();
    const images = (field as { optionImages?: string[] }).optionImages ?? [];
    expect(images[index] ?? '', `optionImages[${index}] of ${JSON.stringify(images)}`).toMatch(/^https?:\/\//);
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// Viewer: Slider
// ─────────────────────────────────────────────────────────────────────────────

const slider = (world: CustomWorld, fieldId: string) => viewer(world).locator(S.viewer.sliderInput(fieldId));

When(
  'I press the keys {string} on the viewer slider {string}',
  async function (this: CustomWorld, keys: string, fieldId: string) {
    const input = slider(this, fieldId);
    await expect(input).toBeVisible({ timeout: 10_000 });
    await input.focus();
    // Comma separated Playwright key names, e.g. "Home,ArrowRight,ArrowRight"
    for (const key of keys.split(',').map((k) => k.trim()).filter(Boolean)) {
      await viewer(this).keyboard.press(key);
    }
    await viewer(this).waitForTimeout(300);
  }
);

When('I click Clear on the viewer slider {string}', async function (this: CustomWorld, fieldId: string) {
  const wrapper = slider(this, fieldId).locator('xpath=ancestor::div[1]');
  await wrapper.getByRole('button', { name: 'Clear', exact: true }).click();
  await viewer(this).waitForTimeout(300);
});

Then(
  'the viewer slider {string} should read {string}',
  async function (this: CustomWorld, fieldId: string, expected: string) {
    const input = slider(this, fieldId);
    await expect(input).toHaveAttribute('data-answered', 'true', { timeout: 10_000 });
    await expect(input).toHaveAttribute('aria-valuetext', expected, { timeout: 10_000 });
  }
);

Then('the viewer slider {string} should be unanswered', async function (this: CustomWorld, fieldId: string) {
  const input = slider(this, fieldId);
  await expect(input).toBeVisible({ timeout: 10_000 });
  await expect(input).toHaveAttribute('data-answered', 'false', { timeout: 10_000 });
});

Then(
  'the viewer slider {string} should span {int} to {int} in steps of {int}',
  async function (this: CustomWorld, fieldId: string, min: number, max: number, step: number) {
    const input = slider(this, fieldId);
    await expect(input).toBeVisible({ timeout: 10_000 });
    await expect(input).toHaveAttribute('min', String(min));
    await expect(input).toHaveAttribute('max', String(max));
    await expect(input).toHaveAttribute('step', String(step));
  }
);

Then(
  'the viewer slider {string} should label its ends {string} and {string}',
  async function (this: CustomWorld, fieldId: string, low: string, high: string) {
    await expect(slider(this, fieldId)).toBeVisible({ timeout: 10_000 });
    await expect(viewer(this).getByText(low, { exact: true }).first()).toBeVisible();
    await expect(viewer(this).getByText(high, { exact: true }).first()).toBeVisible();
  }
);

Then('the viewer should not show a slider value readout', async function (this: CustomWorld) {
  await expect(viewer(this).locator('input[type="range"]').first()).toBeVisible({ timeout: 10_000 });
  await expect(viewer(this).getByTestId(S.viewer.sliderValue)).toHaveCount(0);
});

Then('the viewer slider {string} should not offer Clear', async function (this: CustomWorld, fieldId: string) {
  const wrapper = slider(this, fieldId).locator('xpath=ancestor::div[1]');
  await expect(wrapper.getByRole('button', { name: 'Clear', exact: true })).toHaveCount(0);
});

Then('the viewer slider {string} should offer Clear', async function (this: CustomWorld, fieldId: string) {
  const wrapper = slider(this, fieldId).locator('xpath=ancestor::div[1]');
  await expect(wrapper.getByRole('button', { name: 'Clear', exact: true })).toBeVisible({ timeout: 10_000 });
});

// ─────────────────────────────────────────────────────────────────────────────
// Viewer: Image choice
// ─────────────────────────────────────────────────────────────────────────────

const imageGroup = (world: CustomWorld, fieldId: string) => viewer(world).locator(S.viewer.group(fieldId));
const imageTile = (world: CustomWorld, fieldId: string, label: string) =>
  imageGroup(world, fieldId).locator(S.viewer.tile(label));

Then(
  'the viewer image choice {string} should be a {string} offering {string}',
  async function (this: CustomWorld, fieldId: string, role: string, labels: string) {
    if (role !== 'radiogroup' && role !== 'group') throw new Error(`Role must be "radiogroup" or "group", got "${role}"`);
    const group = imageGroup(this, fieldId);
    await expect(group).toHaveAttribute('role', role, { timeout: 10_000 });
    const expected = labels.split(',').map((l) => l.trim());
    const tiles = group.locator('button[data-tile]');
    await expect(tiles).toHaveCount(expected.length);
    expect(await tiles.evaluateAll((els) => els.map((el) => el.getAttribute('aria-label')))).toEqual(expected);
  }
);

When(
  'I choose {string} on the viewer image choice {string}',
  async function (this: CustomWorld, label: string, fieldId: string) {
    const tile = imageTile(this, fieldId, label);
    await expect(tile).toBeVisible({ timeout: 10_000 });
    await tile.click();
    await viewer(this).waitForTimeout(300);
  }
);

When('I press the key {string} in the viewer', async function (this: CustomWorld, key: string) {
  await viewer(this).keyboard.press(key);
  await viewer(this).waitForTimeout(300);
});

Then(
  'the viewer image choice {string} should have selected {string}',
  async function (this: CustomWorld, fieldId: string, labels: string) {
    const expected = labels === '' ? [] : labels.split(',').map((l) => l.trim());
    const group = imageGroup(this, fieldId);
    await expect(group).toBeVisible({ timeout: 10_000 });
    await expect
      .poll(
        async () =>
          group
            .locator('button[data-tile][data-selected="true"]')
            .evaluateAll((els) => els.map((el) => el.getAttribute('aria-label'))),
        { timeout: 10_000 }
      )
      .toEqual(expected);
  }
);

Then(
  'the viewer image choice {string} option {string} should show a placeholder',
  async function (this: CustomWorld, fieldId: string, label: string) {
    await expect(imageTile(this, fieldId, label).getByTestId(S.viewer.placeholder)).toBeVisible({ timeout: 15_000 });
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// Responses: Excel export with "contains" semantics (list answers are joined by the exporter)
// ─────────────────────────────────────────────────────────────────────────────

Then(
  'the Excel export should have a cell containing {string} under {string}',
  async function (this: CustomWorld, expected: string, columnLabel: string) {
    const page = builder(this);
    await expect(page.getByTestId('responses-table')).toBeVisible({ timeout: 15_000 });

    const exportButton = page.getByRole('button', { name: /export/i }).filter({ hasNot: page.locator('[disabled]') }).first();
    await expect(exportButton).toBeVisible({ timeout: 15_000 });
    await exportButton.click();
    const downloadPromise = page.waitForEvent('download', { timeout: 60_000 });
    await page.getByRole('menuitem', { name: /Export as Excel/i }).click();
    const download = await downloadPromise;

    const dir = path.join(process.cwd(), 'test-results', 'e2e');
    fs.mkdirSync(dir, { recursive: true });
    const dest = path.join(dir, `export-new-fields-b2-${Date.now()}-${Math.random().toString(36).slice(2)}.xlsx`);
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
    expect(excelCellText(sheet!.getRow(2).getCell(col).value)).toContain(expected);
  }
);
