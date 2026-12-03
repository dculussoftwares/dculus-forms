/**
 * Steps for features/new-fields-batch3.feature — Address and Ranking fields.
 *
 * Reuses existing steps for sign-in, publish, short URL, viewer navigation, builder open, rail
 * page, field-settings save, reload, JSON dialog, persisted-schema assertions, card
 * reorder/duplicate, submit + outcome, the responses table, the Excel export, the filter modal
 * and the analytics navigation (all in new-fields-batch1 / response-filters /
 * conditional-logic-downstream steps). Everything new is phrased "batch 3", "address" or
 * "ranking" so it cannot collide. Markup assumptions live in support/newFieldsBatch3Selectors.ts.
 */

import { When, Then, type DataTable } from '@cucumber/cucumber';
import { expect } from '@playwright/test';
import { CustomWorld } from '../support/world';
import { addFieldToPage, createFormViaGraphQL, fetchLatestResponse } from './helpers';
import {
  ADDRESS_PART_KEYS,
  NF3_SELECTORS,
  addressSettingSlug,
  readRankingOrder,
} from '../support/newFieldsBatch3Selectors';
import { NF3_IDS, buildNf3Fixture } from '../support/newFieldsBatch3Fixtures';

const S = NF3_SELECTORS;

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
  'I create a form via GraphQL with the batch 3 fixture {string}',
  async function (this: CustomWorld, name: string) {
    await createFormViaGraphQL(this, buildNf3Fixture(name), 'E2E New Fields Batch 3');
  }
);

When('I add the batch 3 palette field {string}', async function (this: CustomWorld, key: string) {
  const testId = (S.palette as Record<string, string>)[key];
  if (!testId) throw new Error(`Unknown palette key "${key}". Known: ${Object.keys(S.palette).join(', ')}`);
  await addFieldToPage(this, testId);
});

// ─────────────────────────────────────────────────────────────────────────────
// Builder: Address settings
// ─────────────────────────────────────────────────────────────────────────────

async function setCheckbox(world: CustomWorld, testId: string, wanted: boolean) {
  const box = builder(world).getByTestId(testId);
  await expect(box).toBeVisible({ timeout: 10_000 });
  await expect(box).toBeEnabled({ timeout: 10_000 });
  const isChecked = (await box.getAttribute('data-state')) === 'checked';
  if (isChecked !== wanted) await box.click();
  await expect(box).toHaveAttribute('data-state', wanted ? 'checked' : 'unchecked', { timeout: 5_000 });
}

When('I show the address part {string} in the field settings', async function (this: CustomWorld, part: string) {
  await setCheckbox(this, S.settings.showPart(addressSettingSlug(part)), true);
});

When('I hide the address part {string} in the field settings', async function (this: CustomWorld, part: string) {
  await setCheckbox(this, S.settings.showPart(addressSettingSlug(part)), false);
});

When('I require the address part {string} in the field settings', async function (this: CustomWorld, part: string) {
  await setCheckbox(this, S.settings.requirePart(addressSettingSlug(part)), true);
});

When(
  'I do not require the address part {string} in the field settings',
  async function (this: CustomWorld, part: string) {
    await setCheckbox(this, S.settings.requirePart(addressSettingSlug(part)), false);
  }
);

When('I set the address default country to {string}', async function (this: CustomWorld, country: string) {
  const input = builder(this).getByTestId(S.settings.defaultCountryWrapper).locator('input').first();
  await expect(input).toBeVisible({ timeout: 10_000 });
  await input.fill(country);
  await input.blur();
});

// ─────────────────────────────────────────────────────────────────────────────
// Builder: Ranking options
// ─────────────────────────────────────────────────────────────────────────────

const rankingOptionInputs = (world: CustomWorld) =>
  builder(world).getByTestId(S.settings.rankingOptionsWrapper).locator(`${S.settings.rankingOptionRow} input`);

When(
  'I set the ranking option {int} to {string}',
  async function (this: CustomWorld, position: number, text: string) {
    const input = rankingOptionInputs(this).nth(position - 1);
    await expect(input).toBeVisible({ timeout: 10_000 });
    await input.fill(text);
    await input.blur();
  }
);

When('I add the ranking option {string}', async function (this: CustomWorld, text: string) {
  const wrapper = builder(this).getByTestId(S.settings.rankingOptionsWrapper);
  const inputs = rankingOptionInputs(this);
  const before = await inputs.count();
  await wrapper.getByRole('button', { name: /add/i }).first().click();
  await expect(inputs).toHaveCount(before + 1, { timeout: 10_000 });
  await inputs.last().fill(text);
  await inputs.last().blur();
});

// ─────────────────────────────────────────────────────────────────────────────
// Viewer: Address widget
// ─────────────────────────────────────────────────────────────────────────────

function addressGroup(world: CustomWorld, fieldId: string) {
  return viewer(world).locator(S.viewer.group(fieldId)).first();
}

function addressInput(world: CustomWorld, fieldId: string, part: string) {
  if (!(ADDRESS_PART_KEYS as readonly string[]).includes(part)) {
    throw new Error(`Unknown address part "${part}". Known: ${ADDRESS_PART_KEYS.join(', ')}`);
  }
  return addressGroup(world, fieldId).locator(S.viewer.addressInput(part)).first();
}

When(
  'I fill the viewer address field {string} part {string} with {string}',
  async function (this: CustomWorld, fieldId: string, part: string, value: string) {
    const input = addressInput(this, fieldId, part);
    await expect(input).toBeVisible({ timeout: 10_000 });
    await input.fill(value);
  }
);

When('I leave the viewer address field {string}', async function (this: CustomWorld, fieldId: string) {
  // Blur whichever box has focus: focus leaving the whole group trims the text and marks it touched
  await addressGroup(this, fieldId).locator('input:focus').evaluateAll((els) => els.forEach((el) => (el as HTMLElement).blur()));
  await viewer(this).waitForTimeout(300);
});

Then(
  'the viewer address field {string} should show exactly {int} boxes',
  async function (this: CustomWorld, fieldId: string, count: number) {
    await expect(addressGroup(this, fieldId)).toBeVisible({ timeout: 10_000 });
    await expect(addressGroup(this, fieldId).locator('input')).toHaveCount(count, { timeout: 10_000 });
  }
);

Then(
  'the viewer address field {string} should not show the part {string}',
  async function (this: CustomWorld, fieldId: string, part: string) {
    await expect(addressGroup(this, fieldId)).toBeVisible({ timeout: 10_000 });
    await expect(addressGroup(this, fieldId).locator(S.viewer.addressInput(part))).toHaveCount(0);
  }
);

Then(
  'the viewer address field {string} part {string} should contain {string}',
  async function (this: CustomWorld, fieldId: string, part: string, expected: string) {
    await expect(addressInput(this, fieldId, part)).toHaveValue(expected, { timeout: 10_000 });
  }
);

Then(
  'the stored address of {string} should be exactly:',
  async function (this: CustomWorld, fieldId: string, table: DataTable) {
    const expected = table.rowsHash();
    await expect
      .poll(
        async () => {
          try {
            const { data } = await fetchLatestResponse(this);
            return JSON.stringify(sortKeys(data[fieldId]));
          } catch {
            return '__no-response-yet__';
          }
        },
        { timeout: 20_000, message: `stored address of "${fieldId}"` }
      )
      .toBe(JSON.stringify(sortKeys(expected)));
  }
);

function sortKeys(value: unknown): unknown {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
  return Object.fromEntries(Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)));
}

// ─────────────────────────────────────────────────────────────────────────────
// Viewer: Ranking widget
// ─────────────────────────────────────────────────────────────────────────────

function rankingGroup(world: CustomWorld, fieldId: string) {
  return viewer(world).locator(S.viewer.group(fieldId)).first();
}

const moveButton = (world: CustomWorld, fieldId: string, option: string, direction: 'up' | 'down') =>
  rankingGroup(world, fieldId).getByRole('button', { name: S.viewer.rankingMove(option, direction), exact: true });

function asDirection(word: string): 'up' | 'down' {
  if (word !== 'up' && word !== 'down') throw new Error(`Direction must be "up" or "down", got "${word}"`);
  return word;
}

When(
  'I move option {string} {word} on the viewer ranking field {string}',
  async function (this: CustomWorld, option: string, direction: string, fieldId: string) {
    const button = moveButton(this, fieldId, option, asDirection(direction));
    await expect(button).toBeEnabled({ timeout: 10_000 });
    await button.click();
    await viewer(this).waitForTimeout(250);
  }
);

When(
  'I press {string} on the viewer ranking button {string} of field {string}',
  async function (this: CustomWorld, key: string, buttonName: string, fieldId: string) {
    // Keyboard only: focus the real button and press the key (no pointer involved)
    const button = rankingGroup(this, fieldId).getByRole('button', { name: buttonName, exact: true });
    await expect(button).toBeEnabled({ timeout: 10_000 });
    await button.focus();
    await viewer(this).keyboard.press(key);
    await viewer(this).waitForTimeout(250);
  }
);

When('I press {string} on the focused viewer ranking button', async function (this: CustomWorld, key: string) {
  await viewer(this).keyboard.press(key);
  await viewer(this).waitForTimeout(250);
});

Then(
  'the viewer ranking button {string} of field {string} should be focused',
  async function (this: CustomWorld, buttonName: string, fieldId: string) {
    await expect(rankingGroup(this, fieldId).getByRole('button', { name: buttonName, exact: true })).toBeFocused({
      timeout: 5_000,
    });
  }
);

When('I keep the listed order on the viewer ranking field {string}', async function (this: CustomWorld, fieldId: string) {
  const button = rankingGroup(this, fieldId).getByRole('button', { name: S.viewer.rankingKeepOrder, exact: true });
  await expect(button).toBeVisible({ timeout: 10_000 });
  await button.click();
  await viewer(this).waitForTimeout(250);
});

When(
  'I drag the viewer ranking option {string} onto {string} in field {string}',
  async function (this: CustomWorld, option: string, target: string, fieldId: string) {
    // HTML5 drag and drop on the draggable <li> rows (the handle is a decoration inside the row)
    const rows = rankingGroup(this, fieldId).locator(S.viewer.rankingRow);
    // By the visible option text: an edge row has no enabled move button on one side
    const source = rows.filter({ has: viewer(this).getByText(option, { exact: true }) });
    const destination = rows.filter({ has: viewer(this).getByText(target, { exact: true }) });
    await expect(source).toHaveCount(1);
    await source.dragTo(destination);
    await viewer(this).waitForTimeout(300);
  }
);

Then(
  'the viewer ranking field {string} should list {string}',
  async function (this: CustomWorld, fieldId: string, expected: string) {
    const group = rankingGroup(this, fieldId);
    await expect(group).toBeVisible({ timeout: 10_000 });
    await expect
      .poll(async () => (await readRankingOrder(group)).join(' > '), { timeout: 10_000 })
      .toBe(expected);
  }
);

Then(
  'the viewer ranking field {string} should show as not ranked yet',
  async function (this: CustomWorld, fieldId: string) {
    await expect(rankingGroup(this, fieldId).getByText(S.viewer.rankingUnranked)).toBeVisible({ timeout: 10_000 });
  }
);

Then(
  'the viewer ranking field {string} should announce {string}',
  async function (this: CustomWorld, fieldId: string, message: string) {
    await expect(rankingGroup(this, fieldId).locator(S.viewer.rankingLiveRegion)).toHaveText(message, {
      timeout: 5_000,
    });
  }
);

Then(
  'the stored ranking of {string} should be {string}',
  async function (this: CustomWorld, fieldId: string, expected: string) {
    await expect
      .poll(
        async () => {
          try {
            const { data } = await fetchLatestResponse(this);
            const value = data[fieldId];
            return Array.isArray(value) ? value.join(' > ') : `__not-an-array:${JSON.stringify(value)}`;
          } catch {
            return '__no-response-yet__';
          }
        },
        { timeout: 20_000, message: `stored ranking of "${fieldId}"` }
      )
      .toBe(expected);
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// Viewer: validation message
// ─────────────────────────────────────────────────────────────────────────────

Then(
  'the batch 3 form should show the validation message {string}',
  async function (this: CustomWorld, message: string) {
    await expect(viewer(this).locator(S.viewer.fieldError).filter({ hasText: message }).first()).toBeVisible({
      timeout: 10_000,
    });
    await expect(viewer(this).getByTestId(S.viewer.thankYou)).toHaveCount(0);
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// Seeding responses through GraphQL (publish the form first)
// ─────────────────────────────────────────────────────────────────────────────

/** "line1=12 Anna Salai;city=Chennai" -> { line1: '12 Anna Salai', city: 'Chennai' } */
function parseAddress(cell: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const pair of cell.split(';').map((p) => p.trim()).filter(Boolean)) {
    const eq = pair.indexOf('=');
    if (eq < 1) throw new Error(`Bad address pair "${pair}" (expected part=value)`);
    const key = pair.slice(0, eq).trim();
    if (!(ADDRESS_PART_KEYS as readonly string[]).includes(key)) throw new Error(`Unknown address part "${key}"`);
    out[key] = pair.slice(eq + 1).trim();
  }
  return out;
}

When('I submit these batch 3 responses via GraphQL:', async function (this: CustomWorld, table: DataTable) {
  const page = builder(this);
  if (!this.currentFormId) throw new Error('No form created in this scenario');

  for (const row of table.hashes()) {
    const data: Record<string, unknown> = {};
    if (row.address) data[NF3_IDS.address] = parseAddress(row.address);
    if (row.ranking) data[NF3_IDS.ranking] = row.ranking.split('>').map((s) => s.trim());

    const response = await page.evaluate(
      async ({ formId, payload, backendUrl }) => {
        const res = await fetch(backendUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({
            query: `mutation SubmitResponse($input: SubmitResponseInput!) { submitResponse(input: $input) { id } }`,
            variables: { input: { formId, data: payload } },
          }),
        });
        return res.json();
      },
      { formId: this.currentFormId, payload: data, backendUrl: this.backendUrl }
    );
    if (response.errors) throw new Error(`GraphQL error submitting response: ${JSON.stringify(response.errors)}`);
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// Responses table rows + filter UI
// ─────────────────────────────────────────────────────────────────────────────

const bodyRows = (world: CustomWorld) => builder(world).getByTestId(S.responses.table).locator('tbody tr');

Then(
  'the batch 3 responses table should have {int} rows',
  async function (this: CustomWorld, count: number) {
    await expect(builder(this).getByTestId(S.responses.table)).toBeVisible({ timeout: 30_000 });
    await expect.poll(async () => bodyRows(this).count(), { timeout: 20_000 }).toBe(count);
  }
);

Then(
  'the batch 3 responses table should contain {string}',
  async function (this: CustomWorld, text: string) {
    await expect(builder(this).getByTestId(S.responses.table)).toContainText(text, { timeout: 15_000 });
  }
);

Then(
  'the batch 3 responses table should not contain {string}',
  async function (this: CustomWorld, text: string) {
    await expect(builder(this).getByTestId(S.responses.table)).not.toContainText(text, { timeout: 15_000 });
  }
);

When(
  'I add a ranked-first filter for field {string} with option {string}',
  async function (this: CustomWorld, fieldName: string, option: string) {
    const page = builder(this);
    await page.getByTestId(S.filters.addButton).click();

    await page.getByTestId(S.filters.fieldSelect).last().click();
    await page.getByRole('option', { name: fieldName, exact: true }).click();

    await page.getByTestId(S.filters.operatorSelect).last().click();
    await page.getByRole('option', { name: S.filters.rankedFirstOperator, exact: true }).click();

    // The value is a Select of the field's options (not a text box)
    const container = page.getByTestId(S.filters.valueContainer).last();
    await container.getByRole('combobox').click();
    await page.getByRole('option', { name: option, exact: true }).click();
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// Analytics
// ─────────────────────────────────────────────────────────────────────────────

When('I open the field analytics card for {string}', async function (this: CustomWorld, label: string) {
  const page = builder(this);
  const card = page.locator('[class*="cursor-pointer"]').filter({ hasText: label }).first();
  await expect(card).toBeVisible({ timeout: 20_000 });
  await card.click();
  await expect(page.getByTestId(S.analytics.averageRanks)).toBeVisible({ timeout: 20_000 });
});

Then('the ranking average ranks should list in order:', async function (this: CustomWorld, table: DataTable) {
  const rows = builder(this).getByTestId(S.analytics.averageRanks).locator('li');
  const expected = table.hashes();
  await expect(rows).toHaveCount(expected.length, { timeout: 15_000 });
  for (const [index, entry] of expected.entries()) {
    const row = rows.nth(index);
    await expect(row).toContainText(entry.option);
    await expect(row).toContainText(S.analytics.averageRankText(entry.average));
  }
});
