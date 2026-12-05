/**
 * Form viewer offline-safe submit (#512): a submit that gets no answer waits
 * for the connection and is retried with the same submission key, which the
 * server answers with the response it already stored.
 *
 * The respondent is anonymous ("I navigate to the form viewer with the short
 * URL" opens its own browser context), so "offline" is that context's
 * setOffline, which also fires the window online/offline events the viewer
 * listens to.
 *
 * Request recording follows the pattern of "I start recording viewer upload
 * requests" (conditional-logic-data-integrity.steps.ts): a page 'request'
 * listener, which also sees routed and aborted requests and survives a
 * reload of the same page. Stored responses are counted with "the form should
 * have exactly {int} stored response(s)" (form-viewer-respondent.steps.ts).
 */

import { When, Then } from '@cucumber/cucumber';
import { expect } from '@playwright/test';
import type { Page, Route } from 'playwright';
import { CustomWorld } from '../support/world';
import { createFormViaGraphQL, fetchLatestResponse } from './helpers';

// Per-scenario state (each scenario runs to completion within one worker).
// Reset by "I record the submission key of every viewer submit", which every
// scenario of the feature runs in its Background.
let submitKeys: Array<string | null> = [];
let lostReplyResponseIds: string[] = [];
let keyKeptBeforeReload: string | null = null;

/** viewer/src/lib/submission.ts — the viewer has no translations; these strings are English only. */
const OFFLINE_WAITING_TEXT = "You're offline. We'll send your response when you're back online";
const RETRYING_TEXT = "We'll try again in a moment";

// ─────────────────────────────────────────────────────────────────────────────
// Fixture
// ─────────────────────────────────────────────────────────────────────────────

/** One page with one optional text field. */
const offlineSubmitSchema = () => ({
  layout: {
    theme: 'light',
    textColor: '#000000',
    spacing: 'normal',
    code: 'L9',
    content: '<h1>Offline Submit Test</h1>',
    customBackGroundColor: '#ffffff',
    backgroundImageKey: '',
    pageMode: 'multipage',
    isCustomBackgroundColorEnabled: false,
  },
  isShuffleEnabled: false,
  pages: [
    {
      id: 'offline-page-1',
      title: 'Answer',
      order: 0,
      fields: [
        {
          id: 'offline-answer',
          type: 'text_input_field',
          label: 'Answer',
          defaultValue: '',
          prefix: '',
          hint: '',
          placeholder: 'Answer',
          validation: { required: false, type: 'text_field_validation' },
        },
      ],
    },
  ],
});

When('I create a form via GraphQL for offline submit', async function (this: CustomWorld) {
  await createFormViaGraphQL(this, offlineSubmitSchema(), 'E2E Offline Submit Test');
});

// ─────────────────────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────────────────────

function viewerPageOf(world: CustomWorld): Page {
  if (!world.viewerPage) throw new Error('Viewer page is not initialized');
  return world.viewerPage;
}

function formIdOf(world: CustomWorld): string {
  if (!world.currentFormId) throw new Error('No form created in this scenario');
  return world.currentFormId;
}

function isSubmitMutation(method: string, body: string | null): boolean {
  return method === 'POST' && (body ?? '').includes('SubmitResponse');
}

function submissionKeyOf(body: string | null): string | null {
  try {
    const key = JSON.parse(body ?? '')?.variables?.input?.submissionKey;
    return typeof key === 'string' ? key : null;
  } catch {
    return null;
  }
}

async function readKeptSubmissionKey(world: CustomWorld): Promise<string | null> {
  return viewerPageOf(world).evaluate(
    (key) => sessionStorage.getItem(key),
    `dculus_submission_key:${formIdOf(world)}`
  );
}

/**
 * Lets a SubmitResponse request reach the server, then resets the connection
 * so the viewer never gets the reply. `shouldLose` decides per request.
 */
async function loseSubmitReplies(page: Page, shouldLose: () => boolean): Promise<void> {
  await page.route(
    (url) => url.pathname.endsWith('/graphql'),
    async (route: Route) => {
      const request = route.request();
      if (!isSubmitMutation(request.method(), request.postData()) || !shouldLose()) {
        return route.fallback();
      }
      try {
        // The server stores the response here...
        const reply = await route.fetch();
        const body = await reply.json().catch(() => null);
        const id = body?.data?.submitResponse?.id;
        if (typeof id === 'string') lostReplyResponseIds.push(id);
        // ...and the viewer sees a dropped connection instead of the reply.
        await route.abort('connectionreset');
      } catch {
        // The page closed or reloaded mid-request: nothing left to answer.
      }
    }
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Network control
// ─────────────────────────────────────────────────────────────────────────────

When('I record the submission key of every viewer submit', async function (this: CustomWorld) {
  const page = viewerPageOf(this);
  submitKeys = [];
  lostReplyResponseIds = [];
  keyKeptBeforeReload = null;
  page.on('request', (request) => {
    if (isSubmitMutation(request.method(), request.postData())) {
      submitKeys.push(submissionKeyOf(request.postData()));
    }
  });
});

When("the respondent's browser goes offline", async function (this: CustomWorld) {
  const page = viewerPageOf(this);
  await page.context().setOffline(true);
  await expect.poll(() => page.evaluate(() => navigator.onLine), { timeout: 5_000 }).toBe(false);
});

When("the respondent's browser comes back online", async function (this: CustomWorld) {
  const page = viewerPageOf(this);
  await page.context().setOffline(false);
  await expect.poll(() => page.evaluate(() => navigator.onLine), { timeout: 5_000 }).toBe(true);
});

When(
  'the first viewer submit reply is lost after the server stores the response',
  async function (this: CustomWorld) {
    let lost = 0;
    await loseSubmitReplies(viewerPageOf(this), () => lost++ === 0);
  }
);

/**
 * Every reply is lost until the page reloads, so the 5 s automatic retry
 * cannot complete the submit before the scenario reloads, however slow the
 * runner is. A retry before the reload still reaches the server with the
 * same key and is answered with the stored response, so one response remains.
 */
When(
  'viewer submit replies are lost after the server stores the response until the viewer page reloads',
  async function (this: CustomWorld) {
    const page = viewerPageOf(this);
    let reloaded = false;
    page.once('load', () => {
      reloaded = true;
    });
    await loseSubmitReplies(page, () => !reloaded);
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// Submitting and the waiting notice
// ─────────────────────────────────────────────────────────────────────────────

When(
  'I press the viewer submit button without waiting for the thank you screen',
  async function (this: CustomWorld) {
    const submit = viewerPageOf(this).getByTestId('viewer-submit-button');
    await expect(submit).toBeVisible({ timeout: 10_000 });
    await submit.click();
  }
);

Then(
  'the viewer should wait for the connection with a Send now button',
  async function (this: CustomWorld) {
    const page = viewerPageOf(this);
    await expect(page.getByTestId('offline-submit-notice')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('offline-submit-message')).toContainText(OFFLINE_WAITING_TEXT);
    await expect(page.getByTestId('offline-submit-send-now')).toBeVisible();
    await expect(page.getByTestId('thank-you-display')).toHaveCount(0);
  }
);

Then(
  'the viewer should wait to retry sending with a Send now button',
  async function (this: CustomWorld) {
    const page = viewerPageOf(this);
    // A dropped connection while online: another automatic try is scheduled.
    // That try starts 5 s later and takes the notice away while it runs, so
    // the notice, its message, Send now and the absence of an error are read
    // in one DOM snapshot (polled until the waiting state is seen), never as
    // separate assertions an automatic retry could fall between.
    await expect
      .poll(
        () =>
          page.evaluate((retryingText) => {
            const notice = document.querySelector('[data-testid="offline-submit-notice"]');
            const message = document.querySelector('[data-testid="offline-submit-message"]');
            return (
              !!notice &&
              !!message?.textContent?.includes(retryingText) &&
              !!document.querySelector('[data-testid="offline-submit-send-now"]') &&
              !document.querySelector('[data-testid="viewer-submit-error"]')
            );
          }, RETRYING_TEXT),
        { timeout: 15_000, intervals: [100] }
      )
      .toBe(true);
  }
);

When('I press Send now on the waiting notice', async function (this: CustomWorld) {
  const page = viewerPageOf(this);
  const sendNow = page.getByTestId('offline-submit-send-now');
  try {
    await sendNow.click({ timeout: 5_000 });
  } catch (error) {
    // The 5 s automatic retry can win the race and take the notice away; that
    // retry does what "Send now" would have done. It may still be on the wire
    // (the viewer allows a request 30 s), so wait for its thank-you screen,
    // and report the original click failure if it never comes.
    try {
      await expect(page.getByTestId('thank-you-display')).toBeVisible({ timeout: 35_000 });
    } catch {
      throw error;
    }
  }
});

Then(
  'the viewer should still be waiting for the connection without an error',
  async function (this: CustomWorld) {
    const page = viewerPageOf(this);
    // Give a retry that was going to fail or succeed time to settle
    await page.waitForTimeout(1_500);
    await expect(page.getByTestId('offline-submit-notice')).toBeVisible();
    await expect(page.getByTestId('offline-submit-message')).toContainText(OFFLINE_WAITING_TEXT);
    await expect(page.getByTestId('viewer-submit-error')).toHaveCount(0);
    await expect(page.getByTestId('thank-you-display')).toHaveCount(0);
    await expect(page.getByTestId('viewer-submit-button')).toBeVisible();
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// Submission keys
// ─────────────────────────────────────────────────────────────────────────────

Then('no viewer submit request should have been sent', async function (this: CustomWorld) {
  expect(submitKeys, `expected no SubmitResponse request, saw ${submitKeys.length}`).toHaveLength(0);
});

Then(
  'the viewer should have sent {int} submit request(s) with one submission key',
  async function (this: CustomWorld, expected: number) {
    // Give any late duplicate time to show up
    await viewerPageOf(this).waitForTimeout(1_000);
    expect(submitKeys, `expected ${expected} SubmitResponse request(s), saw ${submitKeys.length}`).toHaveLength(
      expected
    );
    expect(submitKeys[0], 'the submit carried no submission key').toMatch(/^[A-Za-z0-9_-]{16,128}$/);
    expect(new Set(submitKeys).size, `submission keys differ: ${submitKeys.join(', ')}`).toBe(1);
  }
);

Then(
  'the submission key of the waiting submit should be kept for the form',
  async function (this: CustomWorld) {
    expect(submitKeys.length, 'no SubmitResponse request was sent').toBeGreaterThan(0);
    const kept = await readKeptSubmissionKey(this);
    expect(kept, 'no submission key in sessionStorage while waiting').toBeTruthy();
    expect(kept).toBe(submitKeys[0]);
    keyKeptBeforeReload = kept;
  }
);

Then(
  'every viewer submit request should have carried the key kept before the reload',
  async function (this: CustomWorld) {
    if (!keyKeptBeforeReload) throw new Error('No submission key was read before the reload');
    await viewerPageOf(this).waitForTimeout(1_000);
    // The lost first attempt (plus any automatic retry before the reload, also
    // lost) and the submit after the reload
    expect(submitKeys.length, `expected at least 2 SubmitResponse requests, saw ${submitKeys.length}`).toBeGreaterThanOrEqual(2);
    for (const key of submitKeys) expect(key).toBe(keyKeptBeforeReload);
  }
);

Then('no submission key should be kept for the form', async function (this: CustomWorld) {
  expect(await readKeptSubmissionKey(this), 'the submission key was not cleared after success').toBeNull();
});

Then('the stored response should be the one whose reply was lost', async function (this: CustomWorld) {
  expect(lostReplyResponseIds.length, 'no lost reply carried a stored response id').toBeGreaterThan(0);
  const { id } = await fetchLatestResponse(this);
  for (const lostId of lostReplyResponseIds) expect(lostId).toBe(id);
});
