/**
 * Card-based forms ("one question at a time") E2E steps.
 *
 * Forms are created via GraphQL with layout.pageMode 'cards'. Cards expose
 * `viewer-card` with `data-step-key` = `${pageId}::${fieldId}`, so "the viewer
 * should show the card for {fieldId}" asserts on the key's field part.
 *
 * Generic viewer steps are reused (click next/previous, fill input, choose
 * radio, submit, thank-you, stored-response assertions, device drafts).
 *
 * The builder toggle is behind the runtime flag VITE_ENABLE_CARD_FORMS, read
 * from window.__APP_CONFIG__; the builder step injects it with an init script.
 */

import { When, Then } from '@cucumber/cucumber';
import { expect } from '@playwright/test';
import type { Page } from 'playwright';
import { CustomWorld } from '../support/world';
import { createFormViaGraphQL } from './helpers';

// ─────────────────────────────────────────────────────────────────────────────
// Fixtures
// ─────────────────────────────────────────────────────────────────────────────

const layout = (pageMode: 'cards' | 'multipage', heading: string) => ({
  theme: 'light',
  textColor: '#000000',
  spacing: 'normal',
  code: 'L9',
  content: `<h1>${heading}</h1>`,
  customBackGroundColor: '#ffffff',
  backgroundImageKey: '',
  pageMode,
  isCustomBackgroundColorEnabled: false,
});

const textField = (id: string, label: string, required = false) => ({
  id,
  type: 'text_input_field',
  label,
  defaultValue: '',
  prefix: '',
  hint: '',
  placeholder: label,
  validation: { required, type: 'text_field_validation' },
});

const textAreaField = (id: string, label: string) => ({
  id,
  type: 'text_area_field',
  label,
  defaultValue: '',
  prefix: '',
  hint: '',
  placeholder: label,
  validation: { required: false, type: 'text_field_validation' },
});

const yesNoField = (id: string, label: string) => ({
  id,
  type: 'radio_field',
  label,
  defaultValue: '',
  prefix: '',
  hint: '',
  options: ['Yes', 'No'],
  validation: { required: false, type: 'fillable_form_field' },
});

/** Two pages, four questions: page 1 holds two cards, page 2 holds two. */
const cardFillSchema = () => ({
  layout: layout('cards', 'Card Form'),
  isShuffleEnabled: false,
  pages: [
    {
      id: 'card-page-1',
      title: 'About you',
      order: 0,
      fields: [textField('card-name', 'Your name', true), textField('card-nick', 'Your nickname')],
    },
    {
      id: 'card-page-2',
      title: 'More',
      order: 1,
      fields: [textField('card-city', 'Your city'), textAreaField('card-notes', 'Anything else')],
    },
  ],
});

/**
 * Page 1: two radios and a bonus field shown when "Show the bonus question?" is Yes.
 * Page 2 is skipped (skipToPage End) when "Skip the middle section?" is Yes.
 */
const cardLogicSchema = () => ({
  layout: layout('cards', 'Card Logic Form'),
  isShuffleEnabled: false,
  pages: [
    {
      id: 'logic-page-1',
      title: 'Start',
      order: 0,
      fields: [
        yesNoField('logic-show', 'Show the bonus question?'),
        yesNoField('logic-skip', 'Skip the middle section?'),
        textField('logic-bonus', 'Bonus question'),
      ],
    },
    { id: 'logic-page-2', title: 'Middle', order: 1, fields: [textField('logic-middle', 'Middle question')] },
    { id: 'logic-page-3', title: 'End', order: 2, fields: [textField('logic-end', 'Final question')] },
  ],
  conditions: [
    {
      id: 'rule-show-bonus',
      enabled: true,
      combinator: 'all',
      terms: [{ fieldId: 'logic-show', operator: 'equals', value: 'Yes' }],
      actions: [{ type: 'showField', fieldIds: ['logic-bonus'] }],
    },
    {
      id: 'rule-skip-middle',
      enabled: true,
      combinator: 'all',
      terms: [{ fieldId: 'logic-skip', operator: 'equals', value: 'Yes' }],
      actions: [{ type: 'skipToPage', pageId: 'logic-page-3' }],
    },
  ],
});

/** A classic (multipage) two-page form the builder toggle turns into cards. */
const cardToggleSchema = () => ({
  layout: layout('multipage', 'Card Toggle Form'),
  isShuffleEnabled: false,
  pages: [
    { id: 'toggle-page-1', title: 'First', order: 0, fields: [textField('toggle-a', 'Question A')] },
    { id: 'toggle-page-2', title: 'Second', order: 1, fields: [textField('toggle-b', 'Question B')] },
  ],
});

When('I create a card-mode form via GraphQL with questions across two pages', async function (this: CustomWorld) {
  await createFormViaGraphQL(this, cardFillSchema(), 'E2E Card Form');
});

When('I create a card-mode form via GraphQL with conditional logic', async function (this: CustomWorld) {
  await createFormViaGraphQL(this, cardLogicSchema(), 'E2E Card Logic Form');
});

When('I create a classic form via GraphQL for the card style toggle', async function (this: CustomWorld) {
  await createFormViaGraphQL(this, cardToggleSchema(), 'E2E Card Toggle Form');
});

// ─────────────────────────────────────────────────────────────────────────────
// Viewer
// ─────────────────────────────────────────────────────────────────────────────

function viewerOf(world: CustomWorld): Page {
  if (!world.viewerPage) throw new Error('Viewer page is not initialized');
  return world.viewerPage;
}

Then('the viewer should show the card for {string}', async function (this: CustomWorld, fieldId: string) {
  const card = viewerOf(this).getByTestId('viewer-card');
  await expect(card).toBeVisible({ timeout: 30_000 });
  await expect(card).toHaveAttribute('data-step-key', new RegExp(`::${fieldId}$`), { timeout: 10_000 });
});

Then('the viewer card progress should read {string}', async function (this: CustomWorld, text: string) {
  await expect(viewerOf(this).getByTestId('viewer-card-progress')).toContainText(text, { timeout: 10_000 });
});

Then('the viewer card should show the section {string}', async function (this: CustomWorld, title: string) {
  await expect(viewerOf(this).getByTestId('viewer-card-section')).toHaveText(title, { timeout: 10_000 });
});

When('I click the card previous arrow', async function (this: CustomWorld) {
  const prev = viewerOf(this).getByTestId('viewer-prev-button');
  await expect(prev).toBeEnabled({ timeout: 10_000 });
  await prev.click();
  await viewerOf(this).waitForTimeout(400);
});

When(
  'I type {string} into the viewer input {string} and press Enter',
  async function (this: CustomWorld, value: string, fieldId: string) {
    const input = viewerOf(this).locator(`input[name="${fieldId}"]`);
    await expect(input).toBeVisible({ timeout: 10_000 });
    await input.fill(value);
    await input.press('Enter');
    await viewerOf(this).waitForTimeout(400);
  }
);

When(
  'I fill the viewer textarea {string} with {string}',
  async function (this: CustomWorld, fieldId: string, value: string) {
    const area = viewerOf(this).locator(`textarea[name="${fieldId}"]`);
    await expect(area).toBeVisible({ timeout: 10_000 });
    await area.fill(value);
  }
);

When('I press Enter in the viewer textarea {string}', async function (this: CustomWorld, fieldId: string) {
  const area = viewerOf(this).locator(`textarea[name="${fieldId}"]`);
  await area.press('Enter');
  await viewerOf(this).waitForTimeout(400);
  // Plain Enter adds a newline and keeps the same card
  await expect(area).toHaveValue(/\n/);
});

// ─────────────────────────────────────────────────────────────────────────────
// Builder toggle
// ─────────────────────────────────────────────────────────────────────────────

When('I open the collaborative builder with card forms enabled', async function (this: CustomWorld) {
  if (!this.page || !this.context) throw new Error('Page is not initialized');
  if (!this.currentFormId) throw new Error('No current form id');
  // Runtime config is read per call from window.__APP_CONFIG__ (config.js leaves a preset value alone)
  await this.context.addInitScript(() => {
    const w = window as unknown as { __APP_CONFIG__?: Record<string, string> };
    w.__APP_CONFIG__ = { ...(w.__APP_CONFIG__ ?? {}), VITE_ENABLE_CARD_FORMS: 'true' };
  });
  await this.page.goto(`${this.baseUrl}/dashboard/form/${this.currentFormId}/builder/page-builder`);
  await expect(this.page.getByTestId('collaborative-form-builder')).toBeVisible({ timeout: 45_000 });
});

When('I choose the form style {string}', async function (this: CustomWorld, style: string) {
  if (!this.page) throw new Error('Page is not initialized');
  await this.page.getByTestId(`form-style-${style}`).click();
  await expect(this.page.getByTestId(`form-style-${style}`)).toHaveAttribute('aria-checked', 'true', {
    timeout: 10_000,
  });
});

Then('the form style {string} should be selected', async function (this: CustomWorld, style: string) {
  if (!this.page) throw new Error('Page is not initialized');
  await expect(this.page.getByTestId(`form-style-${style}`)).toHaveAttribute('aria-checked', 'true', {
    timeout: 10_000,
  });
});

When('I switch the builder style to {string} from the toolbar', async function (this: CustomWorld, style: string) {
  if (!this.page) throw new Error('Page is not initialized');
  const option = this.page.getByTestId(`canvas-toolbar-style-${style}`);
  await option.click();
  await expect(option).toHaveAttribute('aria-checked', 'true', { timeout: 10_000 });
});

When('I go to the next builder card', async function (this: CustomWorld) {
  if (!this.page) throw new Error('Page is not initialized');
  await this.page.getByTestId('builder-card-next').click();
});

Then('the builder canvas should show {string}', async function (this: CustomWorld, position: string) {
  if (!this.page) throw new Error('Page is not initialized');
  await expect(this.page.getByTestId('builder-card-canvas')).toBeVisible({ timeout: 10_000 });
  await expect(this.page.getByTestId('builder-card-position')).toHaveText(position, { timeout: 10_000 });
});

Then('the builder canvas should show pages', async function (this: CustomWorld) {
  if (!this.page) throw new Error('Page is not initialized');
  await expect(this.page.getByTestId('page-card')).toBeVisible({ timeout: 30_000 });
  await expect(this.page.getByTestId('builder-card-canvas')).toHaveCount(0, { timeout: 10_000 });
});

/**
 * The builder's change reaches the viewer through Y.js and its persistence, so
 * reload until the expected presentation shows up instead of sleeping.
 */
async function reloadViewerUntil(world: CustomWorld, assertion: () => Promise<void>): Promise<void> {
  const page = viewerOf(world);
  await expect(async () => {
    await page.reload();
    await page.waitForSelector('[data-testid="form-viewer-renderer"]', { timeout: 15_000 });
    await assertion();
  }).toPass({ timeout: 45_000, intervals: [1_000, 2_000, 3_000] });
}

Then('the viewer should render cards after reloading', async function (this: CustomWorld) {
  const page = viewerOf(this);
  await reloadViewerUntil(this, () =>
    expect(page.getByTestId('viewer-card')).toBeVisible({ timeout: 5_000 })
  );
});

Then('the viewer should render classic pages after reloading', async function (this: CustomWorld) {
  const page = viewerOf(this);
  await reloadViewerUntil(this, async () => {
    await expect(page.getByTestId('viewer-page-indicator')).toBeVisible({ timeout: 5_000 });
    await expect(page.getByTestId('viewer-card')).toHaveCount(0);
  });
});
