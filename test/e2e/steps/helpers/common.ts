/**
 * Common helper functions for E2E tests
 */

import type { Locator, Page } from 'playwright';
import { expect } from '@playwright/test';
import { CustomWorld } from '../../support/world';

export type Credentials = {
  email: string;
  password: string;
};

// Public, disposable local account baked into the `test:e2e` npm scripts. Its password is
// its own (publicly readable mailinator) address, so it must never be used on a hosted target.
const PUBLIC_DEFAULT_E2E_EMAIL = 'cloude2etest@mailinator.com';
const LOCAL_HOSTNAMES = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

function isLocalTarget(url: string): boolean {
  try {
    return LOCAL_HOSTNAMES.has(new URL(url).hostname);
  } catch {
    return false;
  }
}

/**
 * Throws when the public default credentials are combined with a non-local target.
 * Exported for unit testing.
 */
export function assertDefaultCredentialsOnlyLocal(
  _email: string,
  password: string,
  targetUrls: Array<string | undefined>
): void {
  // Only the public default password is the risk; the shared account's email may be reused
  // on hosted targets as long as it has a private password there.
  if (password !== PUBLIC_DEFAULT_E2E_EMAIL) {
    return;
  }
  const remote = targetUrls.find((url) => url && !isLocalTarget(url));
  if (remote) {
    throw new Error(
      `Refusing to run E2E with the public default credentials against a non-local target (${remote}). ` +
        'Set E2E_EMAIL and E2E_PASSWORD to a dedicated account for hosted environments.'
    );
  }
}

/**
 * Get credentials from environment variables
 */
export function getCredentials(): Credentials {
  const email = process.env.E2E_EMAIL;
  const password = process.env.E2E_PASSWORD;

  if (!email || !password) {
    throw new Error('E2E_EMAIL and E2E_PASSWORD must be set for sign-in tests.');
  }

  assertDefaultCredentialsOnlyLocal(email, password, [
    process.env.E2E_FORM_APP_URL,
    process.env.E2E_FORM_VIEWER_URL,
    process.env.E2E_BACKEND_URL,
  ]);

  return { email, password };
}

/**
 * Drag a source element onto a target element.
 * Uses slow manual mouse movement with timing delays to work with DND kit's
 * PointerSensor which requires actual pointer movement past an 8px threshold.
 */
export async function dragOnto(source: Locator, target: Locator): Promise<void> {
  const page = source.page();

  await source.scrollIntoViewIfNeeded();
  await target.scrollIntoViewIfNeeded();

  const sourceBB = await source.boundingBox();
  const targetBB = await target.boundingBox();

  if (!sourceBB || !targetBB) {
    throw new Error('Could not get bounding boxes for drag operation');
  }

  const startX = sourceBB.x + sourceBB.width / 2;
  const startY = sourceBB.y + sourceBB.height / 2;
  const endX = targetBB.x + targetBB.width / 2;
  const endY = targetBB.y + targetBB.height / 2;

  // Move to source, press down, then move slowly to activate DND kit
  await page.mouse.move(startX, startY);
  await page.waitForTimeout(50);
  await page.mouse.down();
  await page.waitForTimeout(100); // Let React process pointerdown

  // Move gradually past the 8px activation threshold
  for (let i = 1; i <= 15; i++) {
    await page.mouse.move(startX + i, startY);
    await page.waitForTimeout(10);
  }

  // Continue to the target with many steps for smooth DND detection
  await page.mouse.move(endX, endY, { steps: 50 });
  await page.waitForTimeout(300);
  await page.mouse.up();
  await page.waitForTimeout(600);
}

/**
 * Adds a field to the current builder page by clicking its tile in the Field
 * Library (ticket #230). The tile only exists in the DOM once the library is
 * visible — either the docked column (the default) or the rail's
 * "+ Add content" mega-panel popover once unpinned — so open the popover only
 * if the tile isn't already on screen.
 */
export async function addFieldToPage(world: CustomWorld, fieldTestId: string): Promise<void> {
  if (!world.page) throw new Error('Page is not initialized');
  const tile = world.page.getByTestId(fieldTestId);
  if (!(await tile.isVisible().catch(() => false))) {
    await world.page.getByTestId('rail-add-content-button').click();
    await expect(tile).toBeVisible({ timeout: 10_000 });
  }
  // Wait for the field count to grow: the page may already hold template fields,
  // so "some field is visible" would pass even if nothing was added.
  const fieldCards = world.page.locator('[data-testid^="draggable-field-"]');
  const before = await fieldCards.count();
  await tile.click();
  await expect(fieldCards).toHaveCount(before + 1, { timeout: 15_000 });
}

/**
 * Opens settings for the most recently added field (last in the list).
 * Hovers to reveal the settings button then clicks it.
 */
export async function openLastFieldSettings(world: CustomWorld): Promise<void> {
  if (!world.page) throw new Error('Page is not initialized');
  const fieldCards = world.page.locator('[data-testid^="draggable-field-"]');
  await expect(fieldCards.last()).toBeVisible({ timeout: 10_000 });
  await fieldCards.last().hover();
  const settingsBtn = fieldCards.last().locator('[data-testid^="field-settings-button-"]');
  await expect(settingsBtn).toBeVisible({ timeout: 5_000 });
  await settingsBtn.click({ force: true });
  const panel = world.page.getByTestId('field-settings-panel');
  // Tall cards (slider, image choice) in the squeezed canvas can swallow the button click:
  // fall back to selecting the field by clicking the card itself.
  if (!(await panel.isVisible({ timeout: 3_000 }).catch(() => false))) {
    await fieldCards.last().click({ position: { x: 10, y: 10 } });
  }
  await expect(panel).toBeVisible({ timeout: 15_000 });
  await world.page.waitForSelector('#field-label', { timeout: 10_000 });
}

/**
 * Field settings autosave: waits until the panel reports every edit as written
 * to the collaborative document ("idle" means nothing was edited).
 */
export async function waitForFieldSettingsSaved(page: Page): Promise<void> {
  // Flush the debounce so a stale "saved" status from an earlier write can't satisfy the wait
  await page.keyboard.press('ControlOrMeta+s');
  await expect(page.getByTestId('field-settings-save-status')).toHaveAttribute(
    'data-status',
    /^(saved|idle)$/,
    { timeout: 10_000 }
  );
}

/** Field settings autosave: waits until edits are held back by validation errors. */
export async function expectFieldSettingsBlockedByErrors(page: Page): Promise<void> {
  await expect(page.getByTestId('field-settings-save-status')).toHaveAttribute(
    'data-status',
    'invalid',
    { timeout: 10_000 }
  );
}

/**
 * Creates a form via GraphQL using the currently signed-in user's organization.
 * Navigates to the form dashboard after creation.
 */
export async function createFormViaGraphQL(
  world: CustomWorld,
  schema: object,
  titlePrefix = 'E2E Test'
): Promise<string> {
  if (!world.page) throw new Error('Page is not initialized');

  await world.page.goto(`${world.baseUrl}/dashboard`);
  await world.page.waitForTimeout(2000);

  const organizationId = await world.page.evaluate(() => {
    const orgFromStorage = localStorage.getItem('organization_id');
    if (orgFromStorage) return orgFromStorage;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const apolloClient = (window as any).__APOLLO_CLIENT__;
    if (apolloClient?.cache) {
      try {
        const cacheData = apolloClient.cache.extract();
        const orgKey = Object.keys(cacheData).find((k: string) => k.startsWith('Organization:'));
        if (orgKey) return orgKey.split(':')[1];
      } catch { /* ignore */ }
    }
    return new URL(window.location.href).searchParams.get('org');
  });

  if (!organizationId) throw new Error('Organization ID not found');

  const formTitle = `${titlePrefix} ${Date.now()}`;
  const response = await world.page.evaluate(
    async ({ orgId, title, formSchema, backendUrl }) => {
      const res = await fetch(backendUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          query: `mutation CreateForm($input: CreateFormInput!) {
            createForm(input: $input) { id title shortUrl }
          }`,
          variables: { input: { title, formSchema, organizationId: orgId } },
        }),
      });
      return res.json();
    },
    { orgId: organizationId, title: formTitle, formSchema: schema, backendUrl: world.backendUrl }
  );

  if (response.errors) throw new Error(`GraphQL error: ${JSON.stringify(response.errors)}`);

  const formId = response.data.createForm.id;
  world.newFormTitle = formTitle;
  world.currentFormId = formId;
  await world.page.goto(`${world.baseUrl}/dashboard/form/${formId}`);
  await expect(world.page.getByTestId('app-sidebar')).toBeVisible({ timeout: 30_000 });
  return formId;
}

/**
 * Fetches the most recently submitted response for the scenario's form
 * (world.currentFormId) via the authenticated builder page. Returns the
 * response row's id and its stored data payload.
 */
export async function fetchLatestResponse(
  world: CustomWorld
): Promise<{ id: string; data: Record<string, unknown> }> {
  if (!world.page) throw new Error('Page is not initialized');
  if (!world.currentFormId) throw new Error('No form created in this scenario');

  const response = await world.page.evaluate(
    async ({ formId, backendUrl }) => {
      const res = await fetch(backendUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          query: `query ResponsesByForm($formId: ID!) {
            responsesByForm(formId: $formId, page: 1, limit: 1) {
              data { id data }
            }
          }`,
          variables: { formId },
        }),
      });
      return res.json();
    },
    { formId: world.currentFormId, backendUrl: world.backendUrl }
  );

  if (response.errors) {
    throw new Error(`GraphQL error fetching responses: ${JSON.stringify(response.errors)}`);
  }
  const first = response.data?.responsesByForm?.data?.[0];
  if (!first) throw new Error('No stored response found for the form');
  return { id: first.id as string, data: first.data as Record<string, unknown> };
}

/**
 * Dashboard -> create screen -> "How do you want to start?". The screen asks for the form
 * type and, when VITE_ENABLE_CARD_FORMS is on, Card or Classic (Card preselected). Classic is
 * picked whenever the question is there, so the rest of a scenario sees the same builder and
 * viewer with the flag on (local) and off (CI).
 */
export async function startFromWizard(
  world: CustomWorld,
  options: { type?: 'form' | 'quiz'; start: 'ai' | 'template' | 'blank' }
): Promise<void> {
  const page = world.page;
  if (!page) throw new Error('Page is not initialized');

  await page.goto('/dashboard');
  await page.getByRole('button', { name: /create form/i }).click();
  const start = page.getByTestId(`wizard-start-${options.start}`);
  await expect(start).toBeVisible({ timeout: 15_000 });

  if (options.type === 'quiz') {
    await page.getByTestId('wizard-type-quiz').click();
    await expect(page.getByTestId('wizard-type-quiz')).toHaveAttribute('aria-checked', 'true');
  }
  const classic = page.getByTestId('wizard-form-style-classic');
  if (await classic.count()) {
    await classic.click();
    await expect(classic).toHaveAttribute('aria-checked', 'true');
  }
  await start.click();
  await page.getByTestId('wizard-next').click();
}

/**
 * Sign in via UI
 */
export async function signInViaUi(world: CustomWorld, options?: { skipGoto?: boolean }) {
  if (!world.page) {
    throw new Error('Page is not initialized');
  }

  const { email, password } = getCredentials();

  if (!options?.skipGoto) {
    // /signin redirects a signed-in visitor away, and contexts may start with a stored session
    // (or an expired one): drop it so the sign-in form is what we fill in.
    await world.page.context().clearCookies();
    await world.page.goto('/signin');
  }

  await world.page.fill('input[name="email"]', email);
  await world.page.fill('input[name="password"]', password);
  await world.page.click('button[type="submit"]');
}

/**
 * Select the first option from a Lexical @-mention picker that just opened
 * (after typing "@" into a mention-enabled RichTextEditor). Tries several
 * selectors since the Lexical mention plugin's floating menu markup isn't
 * pinned to one role/class; falls back to Enter if no option is found via
 * locator (e.g. it's already highlighted and keyboard-selectable).
 */
export async function selectFirstMentionOption(page: Page): Promise<void> {
  await page.waitForTimeout(1000);

  const candidates = [
    page.locator('[role="listbox"] [role="option"]').first(),
    page.locator('[role="menu"] [role="menuitem"]').first(),
    page.locator('[role="option"]').first(),
    page.locator('.mention-menu-item, .mention-option, [data-mention-option]').first(),
  ];

  for (const candidate of candidates) {
    if (await candidate.isVisible({ timeout: 500 }).catch(() => false)) {
      await candidate.click();
      return;
    }
  }

  // No mention picker found via locator — try keyboard selection as a last resort.
  await page.keyboard.press('Enter');
  await page.waitForTimeout(300);
}
