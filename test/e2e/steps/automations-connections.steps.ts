/** Connected accounts, spreadsheet steps and past responses, against test/fake-providers. */
import { Before, Given, Then, When } from '@cucumber/cucumber';
import { expect, type Page } from '@playwright/test';
import { randomBytes } from 'crypto';
import {
  answerConsent,
  connectAccount,
  createAutomation,
  fakeControl,
  fakeFiles,
  gql,
  listUrl,
  page,
  readAutomation,
  sheetStep,
  state,
  type World,
} from './helpers/automations';

interface Accounts {
  mine: string;
  second: string;
  connectionId?: string;
}

type AccountsWorld = World & { accounts?: Accounts };

// Accounts stay in the organization the whole run shares, so every scenario names its own.
const accounts = (world: AccountsWorld): Accounts => {
  const id = randomBytes(5).toString('hex');
  return (world.accounts ??= {
    mine: `mine-${id}@google.test`,
    second: `second-${id}@google.test`,
  });
};

Before({ tags: '@fake-providers' }, function () {
  return process.env.FAKE_PROVIDERS_URL ? undefined : 'skipped';
});

const publishForm = (world: World) =>
  gql(
    world,
    `mutation ($id: ID!) { updateForm(id: $id, input: { isPublished: true }) { id } }`,
    {
      id: world.currentFormId,
    }
  );

const submit = (world: World, name = 'Someone') =>
  gql(
    world,
    `mutation ($input: SubmitResponseInput!) { submitResponse(input: $input) { id } }`,
    {
      input: {
        formId: world.currentFormId,
        data: { 'automation-e2e-name': name },
      },
    }
  );

/** Data rows, without the header. */
const rowCount = async (email: string) =>
  ((await fakeFiles(email))[0]?.rows.length ?? 1) - 1;

const stepCard = (on: Page) =>
  on.locator('[data-testid="automation-step"][data-step-type="google-sheets"]');

async function openSheetStep(world: World, on: Page) {
  await on.goto(`${listUrl(world)}/${state(world).automationId}`);
  await expect(on.getByTestId('automation-steps')).toBeVisible({
    timeout: 45_000,
  });
  const header = stepCard(on).locator('h3 button');
  if ((await header.getAttribute('aria-expanded')) !== 'true')
    await header.click();
  await expect(on.getByTestId('automation-step-settings')).toBeVisible();
}

const accountChoice = (on: Page, email: string) =>
  on.getByTestId('account-picker').getByRole('radio', { name: email });

// ─── Setup ───────────────────────────────────────────────────────────────────

Given(
  'an automation with an unconnected spreadsheet step',
  async function (this: World) {
    state(this).automationId = await createAutomation(this, 'To Sheets', [
      sheetStep(undefined, ''),
    ]);
  }
);

async function spreadsheetAutomation(
  world: AccountsWorld,
  name: string,
  publish: boolean
) {
  await publishForm(world);
  const { mine } = accounts(world);
  accounts(world).connectionId ??= (await connectAccount(world, mine)).id;
  return createAutomation(
    world,
    name,
    [sheetStep(accounts(world).connectionId, name)],
    publish
  );
}

Given(
  'a live automation writing to my own spreadsheet account',
  async function (this: AccountsWorld) {
    state(this).automationId = await spreadsheetAutomation(
      this,
      'Sheet sync',
      true
    );
  }
);

Given(
  'a draft automation writing to my own spreadsheet account',
  async function (this: AccountsWorld) {
    state(this).automationId = await spreadsheetAutomation(
      this,
      'Sheet sync',
      false
    );
  }
);

Given(
  'the form already has {int} responses',
  async function (this: World, count: number) {
    await publishForm(this);
    for (let i = 1; i <= count; i += 1) await submit(this, `Person ${i}`);
  }
);

// ─── Connecting ──────────────────────────────────────────────────────────────

When('I open the spreadsheet step', async function (this: World) {
  await openSheetStep(this, page(this));
});

async function connectFromStep(world: AccountsWorld, email: string) {
  const view = page(world);
  await answerConsent(world, view, { account: email });
  await view.getByTestId('connect-account').click();
  await expect(accountChoice(view, email)).toBeChecked({ timeout: 30_000 });
}

When(
  'I connect a first Google account from the step',
  async function (this: AccountsWorld) {
    await connectFromStep(this, accounts(this).mine);
  }
);

When(
  'I type a file name and connect a second account without applying',
  async function (this: AccountsWorld) {
    await page(this).getByLabel('File name').fill('Typed before leaving');
    await connectFromStep(this, accounts(this).second);
  }
);

Then(
  'I am back on the step with the second account and the typed file name',
  async function (this: AccountsWorld) {
    const view = page(this);
    await expect(accountChoice(view, accounts(this).second)).toBeChecked();
    await expect(view.getByLabel('File name')).toHaveValue(
      'Typed before leaving'
    );
    await expect(view).not.toHaveURL(/#connection/);
  }
);

When(
  'I apply the spreadsheet step and turn the automation on',
  async function (this: World) {
    const view = page(this);
    await view.getByTestId('sheet-settings-apply').click();
    await expect(view.getByTestId('automation-step-settings')).toHaveCount(0);
    await turnOn(view);
  }
);

async function turnOn(view: Page) {
  await expect(view.getByTestId('automation-save-status')).toHaveAttribute(
    'data-state',
    'saved',
    { timeout: 15_000 }
  );
  await view.getByTestId('automation-primary-action').click();
  await expect(view.getByText(/^On · v\d+$/)).toBeVisible({ timeout: 15_000 });
}

Then(
  'the step links to a file with that name in the second account',
  async function (this: AccountsWorld) {
    const view = page(this);
    await openSheetStep(this, view);
    await expect(
      view.getByRole('link', { name: 'Open spreadsheet' })
    ).toBeVisible({ timeout: 30_000 });
    const [created] = await fakeFiles(accounts(this).second);
    await expect(
      view.getByRole('link', { name: 'Open spreadsheet' })
    ).toHaveAttribute('href', new RegExp(created.id));
    expect(
      (await fakeFiles(accounts(this).second)).map((file) => file.name)
    ).toEqual(['Typed before leaving']);
    expect(await fakeFiles(accounts(this).mine)).toEqual([]);
  }
);

When('I cancel at the Google consent screen', async function (this: World) {
  await answerConsent(this, page(this), { error: 'access_denied' });
  await page(this).getByTestId('connect-account').click();
});

Then('the step says I cancelled', async function (this: World) {
  await expect(page(this).getByRole('alert')).toContainText(
    'You cancelled, so nothing was connected.',
    {
      timeout: 30_000,
    }
  );
  const { draftGraph, graph } = await readAutomation(
    this,
    state(this).automationId
  );
  expect(JSON.stringify(draftGraph ?? graph)).not.toContain('connectionId');
});

// ─── Private and shared ──────────────────────────────────────────────────────

When('the colleague opens the spreadsheet step', async function (this: World) {
  await openSheetStep(this, state(this).colleague!);
});

Then(
  'the colleague sees who connected the account but cannot change the step',
  async function (this: AccountsWorld) {
    const view = state(this).colleague!;
    const locked = view.getByTestId('sheet-settings-locked');
    await expect(locked).toContainText('Connected by E2E Test User');
    await expect(locked).not.toContainText(accounts(this).mine);
    await expect(view.getByTestId('sheet-settings-apply')).toHaveCount(0);
    await expect(view.getByTestId('connection-share-switch')).toHaveCount(0);
  }
);

Then(
  'the colleague can still choose another account for it',
  async function (this: AccountsWorld) {
    const view = state(this).colleague!;
    await view.getByRole('button', { name: 'Choose another account' }).click();
    await expect(view.getByTestId('connect-account')).toBeVisible();
    await expect(accountChoice(view, accounts(this).mine)).toHaveCount(0);
  }
);

async function confirmShare(on: Page) {
  await on.getByRole('button', { name: 'Share', exact: true }).click();
}

When('I share the account from the step', async function (this: World) {
  const view = page(this);
  await openSheetStep(this, view);
  await view.getByTestId('connection-share-switch').click();
  await confirmShare(view);
  await expect(view.getByTestId('connection-share-switch')).toBeChecked();
});

Then(
  'the colleague can pick the shared account and cannot share it',
  async function (this: AccountsWorld) {
    const view = state(this).colleague!;
    await openSheetStep(this, view);
    await expect(accountChoice(view, accounts(this).mine)).toBeChecked();
    await expect(view.getByTestId('sheet-settings')).toContainText(
      'Connected by E2E Test User'
    );
    await expect(view.getByTestId('connection-share-switch')).toHaveCount(0);
  }
);

// ─── Settings ────────────────────────────────────────────────────────────────

const accountRow = (world: AccountsWorld) =>
  page(world)
    .getByTestId('account-row')
    .filter({ hasText: accounts(world).mine });

When(
  'I open the connected accounts settings',
  async function (this: AccountsWorld) {
    await page(this).goto(`${this.baseUrl}/settings/accounts`);
    await expect(accountRow(this)).toBeVisible({ timeout: 45_000 });
  }
);

When(
  'I share my account and stop sharing it again',
  async function (this: AccountsWorld) {
    const toggle = accountRow(this).getByTestId('connection-share-switch');
    await toggle.click();
    await confirmShare(page(this));
    await expect(toggle).toBeChecked();
    await toggle.click();
    await expect(toggle).not.toBeChecked();
  }
);

async function removeAccount(world: AccountsWorld) {
  await accountRow(world)
    .getByRole('button', { name: `Remove ${accounts(world).mine}` })
    .click();
  await page(world)
    .getByRole('button', { name: 'Remove', exact: true })
    .last()
    .click();
}

When('I try to remove my account', async function (this: AccountsWorld) {
  await removeAccount(this);
});

Then(
  'the settings list the automation that uses it and keep the account',
  async function (this: AccountsWorld) {
    const row = accountRow(this);
    await expect(row).toContainText(
      'These automations still use this account.'
    );
    await expect(
      row.getByRole('link', { name: `Sheet sync in ${this.newFormTitle}` })
    ).toHaveAttribute(
      'href',
      new RegExp(`/builder/automations/${state(this).automationId}$`)
    );
  }
);

When('the automation is deleted', async function (this: World) {
  await gql(this, `mutation ($id: ID!) { deleteAutomation(id: $id) }`, {
    id: state(this).automationId,
  });
});

When(
  'I remove my account from the settings',
  async function (this: AccountsWorld) {
    await page(this).reload();
    await removeAccount(this);
  }
);

Then(
  'the account is gone from the settings',
  async function (this: AccountsWorld) {
    await expect(accountRow(this)).toHaveCount(0);
  }
);

// ─── Revoked ─────────────────────────────────────────────────────────────────

When(
  "Google revokes my account's access",
  async function (this: AccountsWorld) {
    await fakeControl('revoke', { account: accounts(this).mine });
  }
);

When('a response is submitted to the form', async function (this: World) {
  await submit(this);
});

Then(
  'the step offers to reconnect the account',
  async function (this: AccountsWorld) {
    const view = page(this);
    await expect(async () => {
      await openSheetStep(this, view);
      await expect(view.getByTestId('reconnect-account')).toBeVisible({
        timeout: 3_000,
      });
    }).toPass({ timeout: 60_000 });
    await expect(view.getByRole('alert')).toContainText(
      `Access to ${accounts(this).mine} has ended`
    );
  }
);

When(
  'I reconnect the account from the step',
  async function (this: AccountsWorld) {
    const view = page(this);
    await answerConsent(this, view, { account: accounts(this).mine });
    await view.getByTestId('reconnect-account').click();
    await expect(accountChoice(view, accounts(this).mine)).toBeChecked({
      timeout: 30_000,
    });
    await expect(view.getByTestId('reconnect-account')).toHaveCount(0);
  }
);

Then(
  'the next response is added to the spreadsheet',
  async function (this: AccountsWorld) {
    const before = await rowCount(accounts(this).mine);
    await submit(this);
    await expect
      .poll(() => rowCount(accounts(this).mine), { timeout: 30_000 })
      .toBe(before + 1);
  }
);

// ─── Earlier responses ───────────────────────────────────────────────────────

When('I turn the automation on', async function (this: World) {
  await turnOn(page(this));
});

Then(
  '{int} earlier responses are offered',
  async function (this: World, count: number) {
    await expect(page(this).getByTestId('backfill-offer')).toContainText(
      `${count} earlier responses are not in the sheet yet.`,
      { timeout: 30_000 }
    );
  }
);

When('I add the earlier responses', async function (this: World) {
  await page(this)
    .getByTestId('backfill-offer')
    .getByTestId('backfill-start')
    .click();
});

Then(
  'every response is in the sheet once',
  async function (this: AccountsWorld) {
    await expect(page(this).getByTestId('backfill-offer')).toContainText(
      'Every response is in the sheet.',
      {
        timeout: 60_000,
      }
    );
    const [file] = await fakeFiles(accounts(this).mine);
    const names = file.rows
      .slice(1)
      .map((row) => row.find((cell) => cell.startsWith('Person ')));
    expect(names.sort()).toEqual(['Person 1', 'Person 2', 'Person 3']);
  }
);

// ─── Responses page ──────────────────────────────────────────────────────────

const syncButton = (on: Page) => on.getByTestId('sync-google-sheets');

async function openResponses(world: World) {
  await page(world).goto(
    `${world.baseUrl}/dashboard/form/${world.currentFormId}/responses`
  );
  await expect(syncButton(page(world))).toBeEnabled({ timeout: 45_000 });
}

When(
  'I press the Google Sheets button on the Responses page',
  async function (this: World) {
    await openResponses(this);
    await syncButton(page(this)).click();
  }
);

Then(
  'a new spreadsheet automation opens in the builder',
  async function (this: World) {
    const view = page(this);
    await expect(view).toHaveURL(/\/builder\/automations\/[^/?]+$/, {
      timeout: 30_000,
    });
    await expect(stepCard(view)).toBeVisible({ timeout: 30_000 });
    state(this).automationId = new URL(view.url()).pathname.split('/').pop()!;
  }
);

Given(
  'the form has one live spreadsheet automation instead',
  async function (this: AccountsWorld) {
    await gql(this, `mutation ($id: ID!) { deleteAutomation(id: $id) }`, {
      id: state(this).automationId,
    });
    await spreadsheetAutomation(this, 'Sheet one', true);
  }
);

Then(
  'the Responses page button links to its file',
  async function (this: AccountsWorld) {
    await openResponses(this);
    const [file] = await fakeFiles(accounts(this).mine);
    await expect(
      page(this).locator('a[data-testid="sync-google-sheets"]')
    ).toHaveAttribute('href', new RegExp(file.id));
  }
);

Given(
  'the form has a second spreadsheet automation',
  async function (this: AccountsWorld) {
    await spreadsheetAutomation(this, 'Sheet two', false);
  }
);

Then('the Responses page button lists both', async function (this: World) {
  await openResponses(this);
  await syncButton(page(this)).click();
  const items = page(this).getByRole('menuitem');
  await expect(items).toHaveCount(2);
  for (const name of ['Sheet one', 'Sheet two'])
    await expect(items.filter({ hasText: name })).toBeVisible();
});

// ─── Numbered steps, counting, testing permission ────────────────────────────

Then(
  'the offer says it is counting the responses',
  async function (this: World) {
    await expect(
      page(this).getByRole('status').filter({ hasText: 'Counting responses…' })
    ).toBeVisible();
  }
);

Given(
  'the form has one automation with two spreadsheet steps instead',
  async function (this: AccountsWorld) {
    const { formAutomations } = await gql(
      this,
      `query ($id: ID!) { formAutomations(formId: $id) { id } }`,
      {
        id: this.currentFormId,
      }
    );
    for (const { id } of formAutomations) {
      await gql(this, `mutation ($id: ID!) { deleteAutomation(id: $id) }`, {
        id,
      });
    }
    const { connectionId } = accounts(this);
    await createAutomation(
      this,
      'Both',
      [sheetStep(connectionId, 'First'), sheetStep(connectionId, 'Second')],
      false
    );
  }
);

Then(
  'the Responses page button numbers both steps',
  async function (this: World) {
    await openResponses(this);
    await syncButton(page(this)).click();
    await expect(page(this).getByRole('menuitem')).toHaveText([
      'Both (1)',
      'Both (2)',
    ]);
  }
);

Given(
  'a test run of it failed because the account was revoked',
  async function (this: AccountsWorld) {
    await fakeControl('revoke', { account: accounts(this).mine });
    // A rehearsal runs against a real response.
    await submit(this);
    const id = state(this).automationId;
    const { testAutomation } = await gql(
      this,
      `mutation ($id: ID!) { testAutomation(id: $id) { id } }`,
      { id }
    );
    state(this).runId = testAutomation.id;
    await expect
      .poll(
        async () =>
          (
            await gql(
              this,
              `query ($id: ID!) { automationRun(id: $id) { status } }`,
              { id: testAutomation.id }
            )
          ).automationRun.status,
        { timeout: 30_000 }
      )
      .toBe('FAILED');
  }
);

When('the colleague retries that test run', async function (this: World) {
  const view = state(this).colleague!;
  await view.goto(
    `${listUrl(this)}/${state(this).automationId}/runs?runId=${state(this).runId}`
  );
  await view.getByTestId('retry-automation-run').click({ timeout: 45_000 });
});

Then(
  'the colleague is told the account is not shared with them',
  async function (this: World) {
    await expect(
      state(this).colleague!.getByText(
        /uses an account that is not shared with you/
      )
    ).toBeVisible();
  }
);
