/**
 * Automations E2E steps (#199): build a webhook-action automation in the builder,
 * verify Activate is blocked while the action is unconfigured, activate it once
 * configured, trigger it via a real public-viewer submission, and confirm the run
 * completes with a SUCCESS step.
 *
 * The webhook action's URL field only accepts `https://` (client-side regex in
 * WebhookConfigForm), so a self-hosted local capture endpoint would need a
 * self-signed cert plus NODE_TLS_REJECT_UNAUTHORIZED=0 on the backend process —
 * more risk (weakens TLS verification for every outbound call the backend makes
 * during the run) than it's worth for this scenario. Instead this points the
 * webhook at Postman's public echo endpoint, which always returns HTTP 200 over
 * a validly-signed cert, and only asserts run/step status — not delivered payload
 * content — matching the issue's own documented fallback.
 */

import { Given, When, Then } from '@cucumber/cucumber';
import { expect } from '@playwright/test';
import { CustomWorld } from '../support/world';
import { expectPoll } from '../support/expectPoll';
import { createFormViaGraphQL, createAutomationsHappyPathFormSchema } from './helpers';
import { closeStep, expectCanvas, openStep, stepCard, stepSettings } from './helpers/automations';

const WEBHOOK_TEST_URL = 'https://postman-echo.com/post';

Given('I create a form via GraphQL for the automations happy path', async function (this: CustomWorld) {
  await createFormViaGraphQL(this, createAutomationsHappyPathFormSchema(), 'E2E Automations Test');
});

When('I open the automations tab', async function (this: CustomWorld) {
  if (!this.page) throw new Error('Page is not initialized');
  await this.page.getByTestId('quick-action-automations').click();
  await expect(this.page).toHaveURL(/\/builder\/automations$/, { timeout: 15_000 });
});

When('I create an automation named {string}', async function (this: CustomWorld, name: string) {
  if (!this.page) throw new Error('Page is not initialized');
  await this.page.getByTestId('create-automation-empty-button').click();
  await this.page.getByTestId('automation-start-empty-formSubmitted').click();
  await expect(this.page).toHaveURL(/\/builder\/automations\/[^/?]+$/, { timeout: 20_000 });
  // New automations start with a default name; it is changed in the builder.
  await this.page.getByRole('button', { name: 'New automation' }).click();
  await this.page.locator('input:focus').fill(name);
  await this.page.keyboard.press('Enter');
  await expect(this.page.getByRole('button', { name, exact: true })).toBeVisible({ timeout: 10_000 });
  this.currentAutomationId = new URL(this.page.url()).pathname.split('/').pop();
});

// Old standalone /dashboard/form/:formId/automations/* routes redirect into the builder
// shell at /dashboard/form/:formId/builder/automations/* (#233).
When('I navigate directly to the old automations list URL', async function (this: CustomWorld) {
  if (!this.page) throw new Error('Page is not initialized');
  if (!this.currentFormId) throw new Error('No current form id');
  await this.page.goto(`${this.baseUrl}/dashboard/form/${this.currentFormId}/automations`);
  await expect(this.page.getByTestId('collaborative-form-builder')).toBeVisible({ timeout: 45_000 });
});

When('I navigate directly to the old automation builder URL', async function (this: CustomWorld) {
  if (!this.page) throw new Error('Page is not initialized');
  if (!this.currentFormId) throw new Error('No current form id');
  if (!this.currentAutomationId) throw new Error('No current automation id');
  await this.page.goto(
    `${this.baseUrl}/dashboard/form/${this.currentFormId}/automations/${this.currentAutomationId}`
  );
  await expect(this.page.getByTestId('collaborative-form-builder')).toBeVisible({ timeout: 45_000 });
});

When('I navigate directly to the old automation runs URL', async function (this: CustomWorld) {
  if (!this.page) throw new Error('Page is not initialized');
  if (!this.currentFormId) throw new Error('No current form id');
  if (!this.currentAutomationId) throw new Error('No current automation id');
  await this.page.goto(
    `${this.baseUrl}/dashboard/form/${this.currentFormId}/automations/${this.currentAutomationId}/runs`
  );
  await expect(this.page.getByTestId('collaborative-form-builder')).toBeVisible({ timeout: 45_000 });
});

Then('the URL should redirect to the automations list in the builder', async function (this: CustomWorld) {
  if (!this.page) throw new Error('Page is not initialized');
  await expect(this.page).toHaveURL(
    `${this.baseUrl}/dashboard/form/${this.currentFormId}/builder/automations`,
    { timeout: 15_000 }
  );
});

Then('the URL should redirect to the automation builder tab', async function (this: CustomWorld) {
  if (!this.page) throw new Error('Page is not initialized');
  await expect(this.page).toHaveURL(
    `${this.baseUrl}/dashboard/form/${this.currentFormId}/builder/automations/${this.currentAutomationId}`,
    { timeout: 15_000 }
  );
});

Then('the URL should redirect to the automation runs tab', async function (this: CustomWorld) {
  if (!this.page) throw new Error('Page is not initialized');
  await expect(this.page).toHaveURL(
    `${this.baseUrl}/dashboard/form/${this.currentFormId}/builder/automations/${this.currentAutomationId}/runs`,
    { timeout: 15_000 }
  );
});

Then('I should be in the automation builder', async function (this: CustomWorld) {
  if (!this.page) throw new Error('Page is not initialized');
  await expectCanvas(this.page);
});

When('I add a webhook action step', async function (this: CustomWorld) {
  if (!this.page) throw new Error('Page is not initialized');
  await this.page.getByRole('button', { name: /^Add a step/ }).click();
  await this.page.getByRole('button', { name: 'Webhook', exact: true }).click();
  await expect(stepSettings(this.page)).toBeVisible({ timeout: 10_000 });
});

Then('the action node should show the setup required badge', async function (this: CustomWorld) {
  if (!this.page) throw new Error('Page is not initialized');
  await expect(
    stepCard(this.page, 'webhook').getByText('Setup required', { exact: true })
  ).toBeVisible({ timeout: 10_000 });
});

When('I close the step settings', async function (this: CustomWorld) {
  if (!this.page) throw new Error('Page is not initialized');
  await closeStep(this.page);
  await expect(stepSettings(this.page)).not.toBeVisible({ timeout: 5_000 });
});

When('the automation changes are autosaved', async function (this: CustomWorld) {
  if (!this.page) throw new Error('Page is not initialized');
  // There is no Save button: edits autosave to the draft after a short debounce. The status
  // indicator only reports "saved" once the server has acknowledged everything on screen.
  await expect(this.page.getByTestId('automation-save-status')).toHaveAttribute('data-state', 'saved', {
    timeout: 15_000,
  });
});

When('I try to activate the automation', async function (this: CustomWorld) {
  if (!this.page) throw new Error('Page is not initialized');
  await this.page.getByRole('button', { name: 'Turn on', exact: true }).click();
  // Publishing is refused client-side while the draft has validation issues; the issues list opens
  // and says why. (The server-side AUTOMATION_INVALID_GRAPH check is covered by backend tests.)
  await expect(this.page.getByText(/Fix \d+ issue\(s\) before publishing/)).toBeVisible({ timeout: 10_000 });
});

Then('the automation should still be in Draft status', async function (this: CustomWorld) {
  if (!this.page) throw new Error('Page is not initialized');
  await expect(this.page.getByText('Draft', { exact: true })).toBeVisible({ timeout: 5_000 });
  await expect(this.page.getByRole('button', { name: 'Turn on', exact: true })).toBeVisible({ timeout: 5_000 });
});

When('I pick the problem of the webhook step', async function (this: CustomWorld) {
  if (!this.page) throw new Error('Page is not initialized');
  // The refused publish has left the issues list open.
  await this.page.getByRole('listitem').getByRole('button', { name: /^Webhook/ }).first().press('Enter');
});

When('I pick the problem of the webhook step again', async function (this: CustomWorld) {
  if (!this.page) throw new Error('Page is not initialized');
  await this.page.getByTestId('automation-issues-pill').click();
  await this.page.getByRole('listitem').getByRole('button', { name: /^Webhook/ }).first().press('Enter');
  await expect(this.page.getByRole('listitem').getByRole('button', { name: /^Webhook/ })).toHaveCount(0);
});

Then('its settings are open and have the focus', async function (this: CustomWorld) {
  if (!this.page) throw new Error('Page is not initialized');
  await expect(this.page.getByText(/Fix \d+ issue\(s\) before publishing/)).toHaveCount(0);
  await expect(stepSettings(this.page)).toBeFocused();
});

When('I configure the webhook action with a test delivery URL', async function (this: CustomWorld) {
  if (!this.page) throw new Error('Page is not initialized');
  await openStep(this.page, 'webhook');
  const panel = stepSettings(this.page);

  await panel.locator('#name').fill('Welcome flow webhook');
  await panel.locator('#url').fill(WEBHOOK_TEST_URL);
  await panel.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(panel).not.toBeVisible({ timeout: 5_000 });
});

When('I activate the automation', async function (this: CustomWorld) {
  if (!this.page) throw new Error('Page is not initialized');
  await this.page.getByRole('button', { name: 'Turn on', exact: true }).click();
});

Then('the automation status should be On', async function (this: CustomWorld) {
  if (!this.page) throw new Error('Page is not initialized');
  // The badge reads "On · v<n>" once published.
  await expect(this.page.getByText(/^On · v\d+$/)).toBeVisible({ timeout: 10_000 });
  await expect(this.page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible({ timeout: 10_000 });
});

When('I fill and submit the automations happy path form', async function (this: CustomWorld) {
  if (!this.viewerPage) throw new Error('Viewer page is not initialized');
  await this.viewerPage.locator('input[name="automation-e2e-name"]').fill('Automation E2E Runner');
  await this.viewerPage.locator('input[name="automation-e2e-email"]').fill('automation-e2e@example.com');

  const submitButton = this.viewerPage.getByTestId('viewer-submit-button');
  await expect(submitButton).toBeVisible({ timeout: 10_000 });
  await submitButton.click();
});

When('I open the automation runs view', async function (this: CustomWorld) {
  if (!this.page) throw new Error('Page is not initialized');
  // The Turn on/Publish success toast renders over the header's Runs button, and a resting mouse
  // pointer hovering that toast keeps it open indefinitely. Move the pointer off it and let the
  // toast dismiss before clicking, as a person would.
  await this.page.mouse.move(0, 0);
  await expect(this.page.locator('[data-sonner-toast]')).toHaveCount(0, { timeout: 20_000 });
  await this.page.getByRole('button', { name: 'Runs', exact: true }).click();
  await expect(this.page).toHaveURL(/\/runs$/, { timeout: 15_000 });
});

Then('a run should reach COMPLETED status', async function (this: CustomWorld) {
  if (!this.page) throw new Error('Page is not initialized');
  const page = this.page;

  await expectPoll(
    async () => {
      await page.reload({ waitUntil: 'networkidle' });
      return page
        .getByText('Completed', { exact: true })
        .first()
        .isVisible()
        .catch(() => false);
    },
    {
      timeout: 90_000,
      interval: 3_000,
      message: 'Automation run did not reach COMPLETED status in time',
    }
  );
});

Then("the run's webhook action step should show SUCCESS", async function (this: CustomWorld) {
  if (!this.page) throw new Error('Page is not initialized');
  await this.page.getByText('Completed', { exact: true }).first().click();

  const dialog = this.page.getByRole('dialog');
  await expect(dialog).toBeVisible({ timeout: 15_000 });

  // Scope the status assertion to the webhook step's own row — the run also has an
  // "end" step, so an unscoped `dialog.getByText('Success')` could pass on that step
  // instead of the webhook one. The step label (h4) and its status badge (span) are
  // rendered as siblings under the same immediate wrapper div in AutomationRunDetail.
  const webhookHeading = dialog.getByRole('heading', { level: 4, name: 'Webhook', exact: true });
  await expect(webhookHeading).toBeVisible({ timeout: 10_000 });
  const webhookRow = webhookHeading.locator('xpath=..');
  await expect(webhookRow.getByText('Success', { exact: true })).toBeVisible({ timeout: 10_000 });
  await expect(webhookRow.getByText('Failed', { exact: true })).toHaveCount(0);
});
