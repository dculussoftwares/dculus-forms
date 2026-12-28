/**
 * Automations: Steps/canvas, gallery, list, permissions, duplication and phone width.
 * Automations that are only a starting point are created through GraphQL.
 */
import { DataTable, Given, Then, When } from '@cucumber/cucumber';
import { expect, type Page } from '@playwright/test';
import { randomBytes } from 'crypto';
import { CustomWorld } from '../support/world';
import { expectPoll } from '../support/expectPoll';
import {
  createFormViaGraphQL,
  createAutomationsHappyPathFormSchema,
} from './helpers';

const OLD_URL = 'https://example.com/hook';
const NEW_URL = 'https://example.com/new-hook';

interface BuildingState {
  automationId: string;
  failingId?: string;
  colleague?: Page;
}

type World = CustomWorld & { building?: BuildingState };

const page = (world: CustomWorld): Page => {
  if (!world.page) throw new Error('Page is not initialized');
  return world.page;
};

const state = (world: World): BuildingState =>
  (world.building ??= { automationId: '' });

const listUrl = (world: CustomWorld) =>
  `${world.baseUrl}/dashboard/form/${world.currentFormId}/builder/automations`;
const builderUrl = (world: World, id = state(world).automationId) =>
  `${listUrl(world)}/${id}`;

const bearer = async (on: Page): Promise<string> =>
  (await on.evaluate(() => sessionStorage.getItem('bearer_token'))) ?? '';

async function gql<T = any>(
  world: CustomWorld,
  query: string,
  variables: Record<string, unknown> = {},
  token?: string
): Promise<T> {
  const response = await fetch(world.backendUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token ?? (await bearer(page(world)))}`,
    },
    body: JSON.stringify({ query, variables }),
  });
  const body = (await response.json()) as { data: T; errors?: unknown[] };
  if (body.errors)
    throw new Error(`GraphQL error: ${JSON.stringify(body.errors)}`);
  return body.data;
}

const readAutomation = async (world: CustomWorld, id: string) =>
  (
    await gql(
      world,
      `query ($id: ID!) { automation(id: $id) { name status triggerType graph draftGraph } }`,
      { id }
    )
  ).automation;

/** "trigger,email,end": node types, with actions named by what they do, in path order. */
const describeGraph = (graph: any): string => {
  const next = (id: string) =>
    graph.edges.find((e: any) => e.source === id && e.sourceHandle !== 'false')
      ?.target;
  const names: string[] = [];
  for (
    let id = graph.nodes.find((n: any) => n.type === 'trigger').id;
    id;
    id = next(id)
  ) {
    const node = graph.nodes.find((n: any) => n.id === id);
    names.push(node.type === 'action' ? node.data.actionType : node.type);
  }
  return names.join(',');
};

type Step = { type: string; data: Record<string, unknown> };

const emailStep: Step = {
  type: 'action',
  data: {
    actionType: 'email',
    config: {
      recipientEmail: 'team@example.com',
      subject: 'New',
      message: '<p>New</p>',
    },
  },
};
const webhookStep = (url: string): Step => ({
  type: 'action',
  data: { actionType: 'webhook', config: { url } },
});

async function createAutomation(
  world: CustomWorld,
  name: string,
  steps: Step[],
  publish = false
): Promise<string> {
  const nodes = [
    { id: 'trigger', type: 'trigger', data: { triggerType: 'form.submitted' } },
    ...steps.map((s, i) => ({ id: `step-${i}`, ...s })),
    { id: 'end', type: 'end' },
  ];
  const graph = {
    nodes,
    edges: nodes
      .slice(1)
      .map((n, i) => ({ id: `edge-${i}`, source: nodes[i].id, target: n.id })),
  };
  const { createAutomation: created } = await gql(
    world,
    `mutation ($formId: ID!, $name: String!) {
      createAutomation(formId: $formId, name: $name, triggerType: "form.submitted") { id draftRevision }
    }`,
    { formId: world.currentFormId, name }
  );
  const saved = await gql(
    world,
    `mutation ($id: ID!, $graph: JSON, $revision: Int!) {
      saveAutomationDraft(id: $id, graph: $graph, baseRevision: $revision) { automation { draftRevision } }
    }`,
    { id: created.id, graph, revision: created.draftRevision }
  );
  if (publish) {
    await gql(
      world,
      `mutation ($id: ID!, $revision: Int!) { publishAutomation(id: $id, baseRevision: $revision, activate: true) { id } }`,
      {
        id: created.id,
        revision: saved.saveAutomationDraft.automation.draftRevision,
      }
    );
  }
  return created.id;
}

const stepCard = (on: Page, type: string) =>
  on.locator(`[data-testid="automation-step"][data-step-type="${type}"]`);
const stepHeader = (on: Page, type: string) =>
  stepCard(on, type).locator('h3 button');
const settings = (on: Page) => on.getByTestId('automation-step-settings');

const saved = (on: Page) =>
  expect(on.getByTestId('automation-save-status')).toHaveAttribute(
    'data-state',
    'saved',
    { timeout: 15_000 }
  );

async function openBuilder(world: World, on: Page) {
  await on.goto(builderUrl(world));
  await expect(on.getByTestId('automation-steps')).toBeVisible({
    timeout: 45_000,
  });
}

async function addStepAfter(on: Page, after: string, step: string) {
  await stepCard(on, after)
    .locator('xpath=..')
    .locator('[data-testid^="automation-add-after-"]')
    .click();
  await on.getByTestId(`automation-pick-${step}`).click();
}

// ─── Setup ───────────────────────────────────────────────────────────────────

Given(
  'I have a form for automation building',
  async function (this: CustomWorld) {
    await createFormViaGraphQL(
      this,
      createAutomationsHappyPathFormSchema(),
      'E2E Automation Building'
    );
  }
);

Given(
  'a live automation with an email step and a webhook step',
  async function (this: World) {
    state(this).automationId = await createAutomation(
      this,
      'Team alerts',
      [emailStep, webhookStep(OLD_URL)],
      true
    );
  }
);

Given(
  'an automation with an email step and a webhook step',
  async function (this: World) {
    state(this).automationId = await createAutomation(this, 'Team alerts', [
      emailStep,
      webhookStep(OLD_URL),
    ]);
  }
);

When('I open that automation', async function (this: World) {
  await openBuilder(this, page(this));
});

When(
  'I open the automations list of the form',
  async function (this: CustomWorld) {
    await page(this).goto(listUrl(this));
    await expect(
      page(this).getByRole('heading', { level: 1, name: 'Automations' })
    ).toBeVisible({
      timeout: 45_000,
    });
  }
);

// ─── Steps and canvas ────────────────────────────────────────────────────────

Then(
  'the steps view lists {string}',
  async function (this: CustomWorld, expected: string) {
    const cards = page(this).getByTestId('automation-step');
    await expect
      .poll(
        async () =>
          (
            await cards.evaluateAll((all) =>
              all.map((card) => card.getAttribute('data-step-type'))
            )
          )
            .filter((type) => type !== 'end')
            .join(', '),
        { timeout: 15_000 }
      )
      .toBe(expected);
  }
);

Then(
  'the steps view lists {string} once steps is chosen',
  async function (this: CustomWorld, expected: string) {
    await page(this).getByTestId('automation-view-steps').click();
    await expect(page(this).getByTestId('automation-steps')).toBeVisible();
    for (const type of expected.split(', '))
      await expect(stepCard(page(this), type)).toBeVisible();
  }
);

Then(
  'the canvas shows {int} cards',
  async function (this: CustomWorld, count: number) {
    await expect(page(this).getByTestId('automation-node-card')).toHaveCount(
      count,
      { timeout: 15_000 }
    );
  }
);

Then(
  'the canvas is still shown after reloading',
  async function (this: CustomWorld) {
    await page(this).reload();
    await expect(page(this).getByTestId('automation-canvas')).toBeVisible({
      timeout: 45_000,
    });
  }
);

When(
  'I add a {string} step after the webhook step',
  async function (this: CustomWorld, step: string) {
    await addStepAfter(page(this), 'webhook', step);
  }
);

When(
  'I add a {string} step after the {string} step',
  async function (this: CustomWorld, step: string, after: string) {
    await addStepAfter(page(this), after, step);
    await expect(stepCard(page(this), step)).toBeVisible();
  }
);

Then(
  'the canvas is forced and steps cannot be chosen',
  async function (this: CustomWorld) {
    await expect(page(this).getByTestId('automation-canvas')).toBeVisible({
      timeout: 15_000,
    });
    await expect(
      page(this).getByTestId('automation-view-steps')
    ).toBeDisabled();
    await expect(page(this).getByTestId('automation-split-note')).toBeVisible();
  }
);

When('I remove the split on the canvas', async function (this: CustomWorld) {
  await page(this)
    .getByRole('button', { name: /^Remove split/ })
    .click();
});

Then('steps can be chosen again', async function (this: CustomWorld) {
  await expect(page(this).getByTestId('automation-view-steps')).toBeEnabled({
    timeout: 10_000,
  });
  await expect(page(this).getByTestId('automation-split-note')).toHaveCount(0);
});

When(
  'I remove the {string} step',
  async function (this: CustomWorld, type: string) {
    // A just-added step is already open.
    if (
      (await stepHeader(page(this), type).getAttribute('aria-expanded')) !==
      'true'
    ) {
      await stepHeader(page(this), type).click();
    }
    await settings(page(this)).getByTestId('automation-remove-step').click();
    await expect(stepCard(page(this), type)).toHaveCount(0);
  }
);

Then(
  'the saved draft has the steps {string}',
  async function (this: World, expected: string) {
    await saved(page(this));
    const { draftGraph } = await readAutomation(this, state(this).automationId);
    expect(describeGraph(draftGraph)).toBe(expected.replace(/, /g, ','));
  }
);

// ─── Unapplied edits ─────────────────────────────────────────────────────────

When(
  'I type a new address into the webhook step without applying it',
  async function (this: CustomWorld) {
    const view = page(this);
    if (!(await view.getByTestId('automation-steps').isVisible())) {
      await view.getByTestId('automation-view-steps').click();
    }
    if (
      (await stepHeader(view, 'webhook').getAttribute('aria-expanded')) !==
      'true'
    ) {
      await stepHeader(view, 'webhook').click();
    }
    await settings(view).locator('#url').fill(NEW_URL);
  }
);

// The shared AlertDialog has no dialog role, so it is found by its title.
const question = (on: Page) =>
  on
    .locator('div.fixed.inset-0')
    .filter({
      has: on.getByRole('heading', { name: 'Apply changes to this step?' }),
    });

Then(
  'switching step, view or leaving asks first and keeping keeps what I typed',
  async function (this: CustomWorld) {
    const view = page(this);
    const attempts = [
      () => stepHeader(view, 'email').click(),
      () => view.getByTestId('automation-view-canvas').click(),
      () => view.getByRole('button', { name: 'Back to automations' }).click(),
      () => view.getByRole('button', { name: 'Runs', exact: true }).click(),
    ];
    for (const attempt of attempts) {
      await attempt();
      await expect(question(view)).toBeVisible();
      await question(view)
        .getByRole('button', { name: 'Keep editing' })
        .click();
      await expect(question(view)).toHaveCount(0);
      await expect(settings(view).locator('#url')).toHaveValue(NEW_URL);
    }
  }
);

When(
  'I discard the typed address by switching to the canvas',
  async function (this: CustomWorld) {
    await page(this).getByTestId('automation-view-canvas').click();
    await question(page(this)).getByRole('button', { name: 'Discard' }).click();
    await expect(page(this).getByTestId('automation-canvas')).toBeVisible();
  }
);

Then(
  'the webhook step still has its old address',
  async function (this: CustomWorld) {
    await page(this).getByTestId('automation-view-steps').click();
    await expect(stepCard(page(this), 'webhook')).toContainText(OLD_URL);
  }
);

When(
  'I apply it from the question by going back to the list',
  async function (this: CustomWorld) {
    await page(this)
      .getByRole('button', { name: 'Back to automations' })
      .click();
    await question(page(this))
      .getByRole('button', { name: 'Apply', exact: true })
      .click();
    await expect(page(this)).toHaveURL(/\/builder\/automations$/, {
      timeout: 15_000,
    });
  }
);

Then(
  'the saved draft has the new webhook address',
  async function (this: World) {
    await expect
      .poll(
        async () =>
          JSON.stringify(
            (await readAutomation(this, state(this).automationId)).draftGraph
          ),
        {
          timeout: 15_000,
        }
      )
      .toContain(NEW_URL);
  }
);

// ─── Gallery ─────────────────────────────────────────────────────────────────

async function openGallery(on: Page) {
  await on
    .getByTestId('create-automation-button')
    .or(on.getByTestId('create-automation-empty-button'))
    .click();
  await expect(on.getByTestId('automation-gallery')).toBeVisible();
}

When('I open the gallery', async function (this: CustomWorld) {
  await openGallery(page(this));
});

Then(
  'every gallery start creates its automation',
  async function (this: CustomWorld, table: DataTable) {
    const view = page(this);
    for (const { start, trigger, steps } of table.hashes()) {
      await view.goto(listUrl(this));
      await openGallery(view);
      await view.getByTestId(`automation-start-${start}`).click();
      await expect(view, start).toHaveURL(/\/builder\/automations\/[^/?]+$/, {
        timeout: 20_000,
      });
      const automation = await readAutomation(
        this,
        new URL(view.url()).pathname.split('/').pop()!
      );
      expect(
        [
          automation.triggerType,
          describeGraph(automation.draftGraph ?? automation.graph),
        ],
        start
      ).toEqual([trigger, steps]);
      expect(automation.status, start).toBe('DRAFT');
    }
  }
);

// ─── List ────────────────────────────────────────────────────────────────────

Given(
  'a live automation whose webhook always fails',
  async function (this: World) {
    // The backend answers 404 here; plain http is accepted only by a test server.
    const nowhere = this.backendUrl.replace(/\/graphql$/, '/no-such-endpoint');
    state(this).failingId = await createAutomation(
      this,
      'Broken hook',
      [webhookStep(nowhere)],
      true
    );
  }
);

Given('a draft automation that sends an email', async function (this: World) {
  await createAutomation(this, 'Mail the team', [emailStep]);
});

When('the form receives a response', async function (this: CustomWorld) {
  await gql(
    this,
    `mutation ($id: ID!) { updateForm(id: $id, input: { isPublished: true }) { id } }`,
    {
      id: this.currentFormId,
    }
  );
  await gql(
    this,
    `mutation ($input: SubmitResponseInput!) { submitResponse(input: $input) { id } }`,
    {
      input: { formId: this.currentFormId, data: {} },
    }
  );
});

const row = (on: Page, name: string) =>
  on.getByTestId('automation-row').filter({ hasText: name });

Then(
  'the list describes {string}',
  async function (this: CustomWorld, sentence: string) {
    await expect(
      page(this).getByRole('link', { name: sentence })
    ).toBeVisible();
  }
);

Then(
  'the list filters count {string}',
  async function (this: CustomWorld, expected: string) {
    for (const part of expected.split(', ')) {
      const [filter, count] = part.split(' ');
      await expect(
        page(this).getByTestId(`automation-filter-${filter}`)
      ).toHaveText(new RegExp(`\\s${count}$`), {
        timeout: 15_000,
      });
    }
  }
);

Then(
  'the failing automation is eventually flagged as needing attention',
  async function (this: CustomWorld) {
    const view = page(this);
    await expectPoll(
      async () => {
        await view.reload();
        await expect(view.getByTestId('automation-row').first()).toBeVisible({
          timeout: 30_000,
        });
        return row(view, 'Broken hook')
          .getByText(/Last \d+ run\(s\) failed/)
          .isVisible();
      },
      {
        timeout: 90_000,
        interval: 3_000,
        message: 'The failed run never showed in the list',
      }
    );
  }
);

When(
  'I filter the list to {string}',
  async function (this: CustomWorld, filter: string) {
    await page(this).getByTestId(`automation-filter-${filter}`).click();
  }
);

Then(
  'only the failing automation is listed',
  async function (this: CustomWorld) {
    await expect(page(this).getByTestId('automation-row')).toHaveCount(1);
    await expect(row(page(this), 'Broken hook')).toBeVisible();
  }
);

When(
  'I switch the failing automation off in the list',
  async function (this: CustomWorld) {
    const toggle = row(page(this), 'Broken hook').getByTestId(
      'automation-switch'
    );
    await expect(toggle).toBeChecked();
    await toggle.click();
    await expect(toggle).not.toBeChecked();
    await expect(row(page(this), 'Broken hook')).toContainText(
      'Paused. Nothing is being sent.'
    );
  }
);

Then('the list is translated to Tamil', async function (this: CustomWorld) {
  const view = page(this);
  await view.evaluate(() => localStorage.setItem('dculus.forms.locale', 'ta'));
  await view.reload();
  await expect(
    view.getByRole('heading', { level: 1, name: 'தானியங்கிகள்' })
  ).toBeVisible({ timeout: 45_000 });
  await expect(
    view.getByRole('link', { name: /^ஒருவர் சமர்ப்பிக்கும்போது/ })
  ).toHaveCount(2);
  await expect(view.getByTestId('automation-filter-attention')).toContainText(
    'கவனம் தேவை'
  );
  // No English left in the list itself.
  for (const text of await view.getByTestId('automation-row').allInnerTexts()) {
    expect(text).not.toMatch(/When someone|Last run|Paused|Draft|Not run yet/);
  }
  await view.evaluate(() => localStorage.removeItem('dculus.forms.locale'));
});

// ─── Permissions ─────────────────────────────────────────────────────────────

Given(
  'a colleague who may {string} the form',
  async function (this: World, permission: string) {
    const api = this.backendUrl.replace(/\/graphql$/, '');
    const email = `colleague-${randomBytes(6).toString('hex')}@e2e.test`;
    const password = `Pw!${randomBytes(12).toString('hex')}`;
    const post = async (path: string, body: object, token?: string) => {
      const response = await fetch(`${api}/api/auth/${path}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: this.baseUrl,
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(body),
      });
      if (!response.ok)
        throw new Error(
          `${path} failed: ${response.status} ${await response.text()}`
        );
      return {
        body: (await response.json()) as any,
        token: response.headers.get('set-auth-token') ?? '',
      };
    };

    const ownerToken = await bearer(page(this));
    const { form } = await gql(
      this,
      `query ($id: ID!) { form(id: $id) { organization { id } } }`,
      {
        id: this.currentFormId,
      }
    );
    const account = await post('sign-up/email', {
      email,
      password,
      name: 'Colleague',
    });
    const invitation = await post(
      'organization/invite-member',
      { email, role: 'member', organizationId: form.organization.id },
      ownerToken
    );
    await post(
      'organization/accept-invitation',
      { invitationId: invitation.body.id },
      account.token
    );
    await gql(
      this,
      `mutation ($input: ShareFormInput!) { shareForm(input: $input) { sharingScope } }`,
      {
        input: {
          formId: this.currentFormId,
          sharingScope: 'SPECIFIC_MEMBERS',
          userPermissions: [{ userId: account.body.user.id, permission }],
        },
      }
    );

    this.contextB = await this.browser!.newContext({
      baseURL: this.baseUrl,
      viewport: { width: 1280, height: 720 },
    });
    await this.contextB.addInitScript(() => {
      localStorage.setItem(
        'dculus.coachmarks.dismissed',
        JSON.stringify(['rail', 'design', 'gear', 'brand'])
      );
    });
    const view = await this.contextB.newPage();
    this.pageB = view;
    state(this).colleague = view;
    await view.goto('/signin');
    await view.fill('input[name="email"]', email);
    await view.fill('input[name="password"]', password);
    await view.click('button[type="submit"]');
    await expect(view.getByTestId('app-sidebar')).toBeVisible({
      timeout: 30_000,
    });
  }
);

const colleague = (world: World): Page => state(world).colleague!;

When('the colleague opens that automation', async function (this: World) {
  await openBuilder(this, colleague(this));
});

Then('the colleague cannot change anything', async function (this: World) {
  const view = colleague(this);
  await expect(
    view.getByTestId('automation-builder-readonly-notice')
  ).toBeVisible();
  await expect(view.getByTestId('automation-primary-action')).toHaveCount(0);
  await expect(
    view.locator('[data-testid^="automation-add-after-"]')
  ).toHaveCount(0);
  await stepHeader(view, 'email').click();
  await expect(settings(view)).toBeVisible();
  await expect(view.getByTestId('automation-remove-step')).toHaveCount(0);

  await view.goto(listUrl(this));
  await expect(view.getByTestId('automations-readonly-notice')).toBeVisible({
    timeout: 45_000,
  });
  await expect(view.getByTestId('create-automation-button')).toHaveCount(0);
  await expect(view.getByTestId('automation-switch')).toHaveCount(0);
  await view
    .getByRole('button', { name: 'More actions for Team alerts' })
    .click();
  await expect(view.getByRole('menuitem')).toHaveText(['Run history']);
});

When('the colleague adds a wait step', async function (this: World) {
  await addStepAfter(colleague(this), 'webhook', 'delay');
});

Then(
  "the colleague's draft is saved but turning on needs an owner",
  async function (this: World) {
    const view = colleague(this);
    await saved(view);
    await expect(view.getByTestId('automation-ask-owner')).toBeVisible();
    await expect(view.getByTestId('automation-primary-action')).toBeDisabled();
    // "Saved" shows until the autosave debounce starts, so the server is what is waited for.
    await expect
      .poll(
        async () =>
          describeGraph(
            (await readAutomation(this, state(this).automationId)).draftGraph
          ),
        {
          timeout: 15_000,
        }
      )
      .toBe('trigger,email,webhook,delay,end');
  }
);

Then(
  'the colleague is told about the conflict and my version is kept',
  async function (this: World) {
    await expect(
      colleague(this).getByTestId('automation-conflict-banner')
    ).toBeVisible({ timeout: 15_000 });
    const { draftGraph } = await readAutomation(this, state(this).automationId);
    expect(describeGraph(draftGraph)).toBe('trigger,delay,email,webhook,end');
  }
);

// ─── Duplication and phone width ─────────────────────────────────────────────

When(
  'I duplicate it from the automations list',
  async function (this: CustomWorld) {
    await page(this).goto(listUrl(this));
    await page(this)
      .getByRole('button', { name: 'More actions for Team alerts' })
      .click();
    await page(this).getByRole('menuitem', { name: 'Duplicate' }).click();
    await expect(page(this).getByTestId('automation-row')).toHaveCount(2, {
      timeout: 15_000,
    });
  }
);

const automationsOf = async (world: CustomWorld, formId: string) =>
  (
    await gql(
      world,
      `query ($formId: ID!) { formAutomations(formId: $formId) { name status graph draftGraph } }`,
      { formId }
    )
  ).formAutomations as {
    name: string;
    status: string;
    graph: any;
    draftGraph: any;
  }[];

Then(
  'there is a draft copy with the same steps',
  async function (this: CustomWorld) {
    const all = await automationsOf(this, this.currentFormId!);
    expect(new Set(all.map((a) => a.name)).size).toBe(2);
    for (const automation of all) {
      expect(automation.status).toBe('DRAFT');
      expect(describeGraph(automation.draftGraph ?? automation.graph)).toBe(
        'trigger,email,webhook,end'
      );
    }
  }
);

Then(
  'duplicating the form copies both automations as drafts',
  async function (this: CustomWorld) {
    const { duplicateForm } = await gql(
      this,
      `mutation ($id: ID!) { duplicateForm(id: $id) { id } }`,
      {
        id: this.currentFormId,
      }
    );
    const copies = await automationsOf(this, duplicateForm.id);
    expect(copies.map((a) => a.status)).toEqual(['DRAFT', 'DRAFT']);
    await page(this).goto(
      `${this.baseUrl}/dashboard/form/${duplicateForm.id}/builder/automations`
    );
    await expect(page(this).getByTestId('automation-row')).toHaveCount(2, {
      timeout: 45_000,
    });
  }
);

When('I use a phone sized screen', async function (this: CustomWorld) {
  await page(this).setViewportSize({ width: 375, height: 740 });
});

Then('the page fits the screen', async function (this: CustomWorld) {
  const view = page(this);
  const overflow = await view.evaluate(() => {
    const width = window.innerWidth;
    return Array.from(
      document.querySelectorAll('button, [role="switch"], input')
    )
      .filter((element) => {
        const box = element.getBoundingClientRect();
        // Things inside a horizontally scrolling strip are reachable by swiping.
        let parent = element.parentElement;
        while (
          parent &&
          !['auto', 'scroll'].includes(getComputedStyle(parent).overflowX)
        )
          parent = parent.parentElement;
        const scrolls = parent && parent.scrollWidth > parent.clientWidth;
        return (
          box.width > 0 && !scrolls && (box.right > width + 1 || box.left < -1)
        );
      })
      .map(
        (element) =>
          element.getAttribute('aria-label') ||
          element.textContent ||
          element.outerHTML.slice(0, 80)
      );
  });
  expect(overflow, 'controls cut off by the screen edge').toEqual([]);
});
