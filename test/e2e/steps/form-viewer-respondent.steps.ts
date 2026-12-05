/**
 * Form viewer respondent steps: device drafts (#508), upload when picked
 * (#509) and the double-submit guard.
 *
 * The respondent is anonymous: "I navigate to the form viewer with the short
 * URL" opens the viewer in its own browser context with no session, so the
 * viewer keeps answers in localStorage (`dculus_device_draft:<formId>`), not
 * in an account draft. Save-and-resume is on by default (settings.saveProgress
 * absent = enabled, see isSaveProgressEnabled in @dculus/types), so the forms
 * below need no settings change.
 *
 * Upload counting reuses "I start recording viewer upload requests" and
 * "exactly {int} viewer upload request(s) should have been recorded" from
 * conditional-logic-data-integrity.steps.ts.
 *
 * Storage: with real storage configured on the backend (local `pnpm dev`),
 * held uploads are passed through to the backend once released. Where the
 * backend has no bucket (the CI e2e-local job stubs S3), set
 * E2E_STUB_UPLOADS=true and the released upload is answered with a key of the
 * shape the backend returns, so the viewer's behaviour is still exercised.
 */

import { randomUUID } from 'crypto';
import { When, Then } from '@cucumber/cucumber';
import { expect } from '@playwright/test';
import type { Page, Route } from 'playwright';
import { CustomWorld } from '../support/world';
import { createFormViaGraphQL, fetchLatestResponse } from './helpers';

// Per-scenario state (each scenario runs to completion within one worker)
let releaseUploads: (() => void) | null = null;
let submitMutationCount = 0;

const stubUploads = process.env.E2E_STUB_UPLOADS === 'true';

// ─────────────────────────────────────────────────────────────────────────────
// Fixtures
// ─────────────────────────────────────────────────────────────────────────────

const baseLayout = (heading: string) => ({
  theme: 'light',
  textColor: '#000000',
  spacing: 'normal',
  code: 'L9',
  content: `<h1>${heading}</h1>`,
  customBackGroundColor: '#ffffff',
  backgroundImageKey: '',
  pageMode: 'multipage',
  isCustomBackgroundColorEnabled: false,
});

const textField = (id: string, label: string) => ({
  id,
  type: 'text_input_field',
  label,
  defaultValue: '',
  prefix: '',
  hint: '',
  placeholder: label,
  validation: { required: false, type: 'text_field_validation' },
});

/** Two pages with one optional text field each. */
const deviceDraftSchema = () => ({
  layout: baseLayout('Device Draft Test'),
  isShuffleEnabled: false,
  pages: [
    { id: 'draft-page-1', title: 'About you', order: 0, fields: [textField('draft-name', 'Your name')] },
    { id: 'draft-page-2', title: 'Where', order: 1, fields: [textField('draft-city', 'Your city')] },
  ],
});

/** One page: an optional file upload field and an optional text field. */
const uploadOnPickSchema = () => ({
  layout: baseLayout('Upload On Pick Test'),
  isShuffleEnabled: false,
  pages: [
    {
      id: 'pick-page-1',
      title: 'Attachments',
      order: 0,
      fields: [
        {
          id: 'pick-file',
          type: 'file_upload_field',
          label: 'Attachment',
          hint: 'Upload a file.',
          maxFileSizeMb: 10,
          maxFiles: 1,
          allowedMimeTypes: [],
          validation: { required: false },
        },
        textField('pick-note', 'Note'),
      ],
    },
  ],
});

/** One page with one optional text field. */
const singleSubmitSchema = () => ({
  layout: baseLayout('Double Submit Test'),
  isShuffleEnabled: false,
  pages: [{ id: 'once-page-1', title: 'Once', order: 0, fields: [textField('once-answer', 'Answer')] }],
});

When('I create a form via GraphQL for device draft restore', async function (this: CustomWorld) {
  await createFormViaGraphQL(this, deviceDraftSchema(), 'E2E Device Draft Test');
});

When('I create a form via GraphQL for upload on pick', async function (this: CustomWorld) {
  await createFormViaGraphQL(this, uploadOnPickSchema(), 'E2E Upload On Pick Test');
});

When('I create a form via GraphQL for the double-submit guard', async function (this: CustomWorld) {
  await createFormViaGraphQL(this, singleSubmitSchema(), 'E2E Double Submit Test');
});

// ─────────────────────────────────────────────────────────────────────────────
// Device draft helpers
// ─────────────────────────────────────────────────────────────────────────────

function viewerPageOf(world: CustomWorld): Page {
  if (!world.viewerPage) throw new Error('Viewer page is not initialized');
  return world.viewerPage;
}

function formIdOf(world: CustomWorld): string {
  if (!world.currentFormId) throw new Error('No form created in this scenario');
  return world.currentFormId;
}

/** The raw device draft for the scenario's form, or null when none is stored. */
async function readStoredDeviceDraft(world: CustomWorld): Promise<string | null> {
  return viewerPageOf(world).evaluate(
    (key) => localStorage.getItem(key),
    `dculus_device_draft:${formIdOf(world)}`
  );
}

async function waitForViewerForm(page: Page): Promise<void> {
  await expect(page.getByTestId('form-viewer-renderer')).toBeVisible({ timeout: 30_000 });
}

// ─────────────────────────────────────────────────────────────────────────────
// Device draft steps
// ─────────────────────────────────────────────────────────────────────────────

Then('no device draft should be stored for the form', async function (this: CustomWorld) {
  const page = viewerPageOf(this);
  await waitForViewerForm(page);
  // Longer than the 800 ms write debounce, so a write that was going to happen has happened
  await page.waitForTimeout(1_500);
  expect(await readStoredDeviceDraft(this), 'expected no device draft in localStorage').toBeNull();
});

Then(
  'the device draft should hold {string} for {string}',
  async function (this: CustomWorld, value: string, fieldId: string) {
    // Writes are debounced (800 ms after the last change), so poll for the value
    await expect
      .poll(
        async () => {
          const raw = await readStoredDeviceDraft(this);
          return raw ? (JSON.parse(raw).answers?.[fieldId] ?? null) : null;
        },
        { timeout: 10_000, message: `device draft never held "${value}" for "${fieldId}"` }
      )
      .toBe(value);
  }
);

Then(
  'the device draft should hold an uploaded file key for {string}',
  async function (this: CustomWorld, fieldId: string) {
    await expect
      .poll(
        async () => {
          const raw = await readStoredDeviceDraft(this);
          const files = raw ? JSON.parse(raw).answers?.[fieldId] : null;
          return Array.isArray(files) ? files.join(',') : '';
        },
        { timeout: 15_000, message: `device draft never held an uploaded file key for "${fieldId}"` }
      )
      .toContain(`files/form-response/${formIdOf(this)}/`);
  }
);

When('I reload the viewer page', async function (this: CustomWorld) {
  const page = viewerPageOf(this);
  await page.reload();
  await waitForViewerForm(page);
});

When('I reopen the form in the viewer', async function (this: CustomWorld) {
  if (!this.formShortUrl) throw new Error('Form short URL is not set');
  const page = viewerPageOf(this);
  await page.goto(`/f/${this.formShortUrl}`);
  await waitForViewerForm(page);
});

Then('the viewer should show the restored draft notice', async function (this: CustomWorld) {
  await expect(viewerPageOf(this).getByTestId('draft-restored')).toBeVisible({ timeout: 10_000 });
});

Then('the viewer should not show the restored draft notice', async function (this: CustomWorld) {
  const page = viewerPageOf(this);
  await waitForViewerForm(page);
  await expect(page.getByTestId('draft-restored')).toHaveCount(0);
});

When('I start over from the restored draft notice', async function (this: CustomWorld) {
  const page = viewerPageOf(this);
  await page.getByTestId('draft-start-over').click();
  const confirm = page.getByTestId('draft-start-over-confirm');
  await expect(confirm).toBeVisible({ timeout: 5_000 });
  await confirm.click();
  await expect(page.getByTestId('draft-restored')).toHaveCount(0, { timeout: 10_000 });
});

Then('the viewer input {string} should be empty', async function (this: CustomWorld, fieldId: string) {
  const input = viewerPageOf(this).locator(`input[name="${fieldId}"]`);
  await expect(input).toBeVisible({ timeout: 10_000 });
  await expect(input).toHaveValue('');
});

// ─────────────────────────────────────────────────────────────────────────────
// Upload when picked
// ─────────────────────────────────────────────────────────────────────────────

const isUploadPost = (route: Route) =>
  route.request().method() === 'POST' && new URL(route.request().url()).pathname.endsWith('/upload');

/**
 * Holds every viewer upload until "I release the held viewer uploads", so the
 * "Uploading…" state can be asserted however fast the upload would be.
 */
When('I hold viewer upload requests until released', async function (this: CustomWorld) {
  const page = viewerPageOf(this);
  const formId = formIdOf(this);
  const released = new Promise<void>((resolve) => {
    releaseUploads = resolve;
  });

  await page.route(
    (url) => url.pathname.endsWith('/upload'),
    async (route) => {
      if (!isUploadPost(route)) return route.continue();
      await released;
      if (!stubUploads) return route.continue();

      // No bucket behind the backend: answer as the backend does after a successful upload
      const origin = route.request().headers()['origin'] ?? '*';
      const key = `files/form-response/${formId}/${Date.now()}-${randomUUID()}-report-final.pdf`;
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: {
          'Access-Control-Allow-Origin': origin,
          'Access-Control-Allow-Credentials': 'true',
        },
        body: JSON.stringify({
          key,
          url: key,
          type: 'FormResponse',
          originalName: 'Report Final.pdf',
          size: 512,
          mimeType: 'application/pdf',
        }),
      });
    }
  );
});

When('I release the held viewer uploads', async function (this: CustomWorld) {
  if (!releaseUploads) throw new Error('Viewer uploads are not being held');
  releaseUploads();
  releaseUploads = null;
});

When(
  'I pick the file {string} for the {string} upload field in the viewer',
  async function (this: CustomWorld, fileName: string, fieldId: string) {
    const page = viewerPageOf(this);
    const input = page.getByTestId(`file-upload-input-${fieldId}`);
    await expect(input).toBeAttached({ timeout: 10_000 });
    // A small but well-formed PDF, so a backend that checks file contents accepts it
    await input.setInputFiles({
      name: fileName,
      mimeType: 'application/pdf',
      buffer: Buffer.from(
        '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n' +
          '2 0 obj<</Type/Pages/Kids[]/Count 0>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n'
      ),
    });
  }
);

Then('the file chip should show the upload in progress', async function (this: CustomWorld) {
  const page = viewerPageOf(this);
  const chip = page.locator('[data-upload-status="uploading"]');
  await expect(chip).toHaveCount(1, { timeout: 5_000 });
  await expect(chip.getByRole('status')).toHaveText('Uploading…');
});

Then('the file chip should finish uploading', async function (this: CustomWorld) {
  const page = viewerPageOf(this);
  await expect(page.locator('[data-upload-status="uploading"]')).toHaveCount(0, { timeout: 30_000 });
  await expect(page.locator('[data-upload-status="failed"]')).toHaveCount(0);
  await expect(page.locator('[data-upload-status="done"]')).toHaveCount(1);
});

Then(
  'the file chip should show a name matching {string}',
  async function (this: CustomWorld, pattern: string) {
    const chipName = viewerPageOf(this).getByTestId('file-upload-chip-name');
    await expect(chipName).toHaveCount(1, { timeout: 10_000 });
    await expect(chipName).toHaveText(new RegExp(pattern, 'i'));
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// Double-submit guard
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Counts SubmitResponse mutations the viewer sends, and slows each one down
 * so further clicks land while the first submit is still in flight.
 */
When('I start recording viewer submit mutations', async function (this: CustomWorld) {
  const page = viewerPageOf(this);
  submitMutationCount = 0;
  await page.route(
    (url) => url.pathname.endsWith('/graphql'),
    async (route) => {
      const body = route.request().postData() ?? '';
      if (route.request().method() !== 'POST' || !body.includes('SubmitResponse')) {
        return route.continue();
      }
      submitMutationCount++;
      await new Promise((resolve) => setTimeout(resolve, 1_500));
      return route.continue();
    }
  );
});

When('I click the viewer submit button repeatedly', async function (this: CustomWorld) {
  const page = viewerPageOf(this);
  const submit = page.getByTestId('viewer-submit-button');
  await expect(submit).toBeVisible({ timeout: 10_000 });
  // Two clicks before React re-renders, then another while the submit is in flight
  await submit.dblclick();
  await page.waitForTimeout(200);
  await submit.click({ force: true, timeout: 2_000 }).catch(() => {
    // The button may already be gone (thank-you screen): nothing left to click
  });
  await expect(page.getByTestId('thank-you-display')).toBeVisible({ timeout: 30_000 });
});

Then(
  'exactly {int} viewer submit mutation(s) should have been recorded',
  async function (this: CustomWorld, expected: number) {
    // Give any late duplicate time to show up
    await viewerPageOf(this).waitForTimeout(1_000);
    expect(submitMutationCount, `expected ${expected} SubmitResponse mutation(s), saw ${submitMutationCount}`).toBe(
      expected
    );
  }
);

Then('the form should have exactly {int} stored response(s)', async function (this: CustomWorld, expected: number) {
  if (!this.page) throw new Error('Page is not initialized');
  const response = await this.page.evaluate(
    async ({ formId, backendUrl }) => {
      const res = await fetch(backendUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          query: `query ResponsesByForm($formId: ID!) {
            responsesByForm(formId: $formId, page: 1, limit: 10) { total }
          }`,
          variables: { formId },
        }),
      });
      return res.json();
    },
    { formId: formIdOf(this), backendUrl: this.backendUrl }
  );
  if (response.errors) {
    throw new Error(`GraphQL error counting responses: ${JSON.stringify(response.errors)}`);
  }
  expect(response.data?.responsesByForm?.total).toBe(expected);
});

Then(
  'the stored response should hold an uploaded file key for {string}',
  async function (this: CustomWorld, fieldId: string) {
    if (!this.page) throw new Error('Page is not initialized');
    const { data } = await fetchLatestResponse(this);
    const files = data[fieldId];
    expect(Array.isArray(files), `expected a file list for "${fieldId}", got ${JSON.stringify(files)}`).toBe(true);
    expect((files as string[]).join(',')).toContain(`files/form-response/${formIdOf(this)}/`);
  }
);
