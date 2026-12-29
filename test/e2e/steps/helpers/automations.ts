/** Shared by the automation step files. */
import { CustomWorld } from '../../support/world';
import { expect, type Page } from '@playwright/test';

export interface BuildingState {
  runId?: string;
  automationId: string;
  failingId?: string;
  colleague?: Page;
}

export type World = CustomWorld & { building?: BuildingState };

export const page = (world: CustomWorld): Page => {
  if (!world.page) throw new Error('Page is not initialized');
  return world.page;
};

export const state = (world: World): BuildingState =>
  (world.building ??= { automationId: '' });

export const listUrl = (world: CustomWorld) =>
  `${world.baseUrl}/dashboard/form/${world.currentFormId}/builder/automations`;
export const builderUrl = (world: World, id = state(world).automationId) =>
  `${listUrl(world)}/${id}`;

export const bearer = async (on: Page): Promise<string> =>
  (await on.evaluate(() => sessionStorage.getItem('bearer_token'))) ?? '';

export async function gql<T = any>(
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

export const readAutomation = async (world: CustomWorld, id: string) =>
  (
    await gql(
      world,
      `query ($id: ID!) { automation(id: $id) { name status triggerType graph draftGraph } }`,
      { id }
    )
  ).automation;

/** "trigger,email,end": node types, with actions named by what they do, in path order. */
export const describeGraph = (graph: any): string => {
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

export type Step = { type: string; data: Record<string, unknown> };

export const emailStep: Step = {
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
export const webhookStep = (url: string): Step => ({
  type: 'action',
  data: { actionType: 'webhook', config: { url } },
});

export async function createAutomation(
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

// ─── Google, played by test/fake-providers ───────────────────────────────────

export const fakeUrl = () => process.env.FAKE_PROVIDERS_URL!;

export async function fakeControl(
  command: string,
  input: object = {}
): Promise<any> {
  const response = await fetch(`${fakeUrl()}/__control/${command}`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
  return response.json();
}

export const fakeFiles = async (owner: string) =>
  (
    (await fakeControl('state')).files as {
      id: string;
      owner: string;
      name: string;
      rows: string[][];
      deleted: boolean;
    }[]
  ).filter((file) => file.owner === owner && !file.deleted);

/**
 * Stands in for the consent screen. The browser cannot be intercepted on a redirect, so our own
 * sign-in address is fetched for it and the "provider" sends it straight back.
 */
export async function answerConsent(
  world: CustomWorld,
  on: Page,
  answer: { account: string } | { error: string }
) {
  const api = world.backendUrl.replace(/\/graphql$/, '');
  await on.unroute(`${api}/api/integrations/*/auth?*`);
  await on.route(`${api}/api/integrations/*/auth?*`, async (route) => {
    const response = await route.fetch({ maxRedirects: 0 });
    const consent = new URL(response.headers().location);
    const callback = new URL(
      route
        .request()
        .url()
        .replace(/\/auth\?.*$/, '/callback')
    );
    callback.searchParams.set('state', consent.searchParams.get('state') ?? '');
    if ('error' in answer) callback.searchParams.set('error', answer.error);
    else callback.searchParams.set('code', `account:${answer.account}`);
    await route.fulfill({
      status: 302,
      headers: { ...response.headers(), location: callback.toString() },
    });
  });
}

/** Connects an account for the signed-in user without the screens, as setup. */
export async function connectAccount(
  world: CustomWorld,
  email: string
): Promise<{ id: string; organizationId: string }> {
  const api = world.backendUrl.replace(/\/graphql$/, '');
  const token = await bearer(page(world));
  const { form } = await gql(
    world,
    `query ($id: ID!) { form(id: $id) { organization { id } } }`,
    {
      id: world.currentFormId,
    }
  );
  const { startConnection } = await gql(
    world,
    `mutation ($o: ID!) { startConnection(organizationId: $o, provider: "google", returnTo: "/dashboard") }`,
    { o: form.organization.id }
  );
  const start = await fetch(api + startConnection, {
    headers: { Authorization: `Bearer ${token}` },
    redirect: 'manual',
  });
  const consent = new URL(start.headers.get('location')!);
  const cookie = start.headers
    .getSetCookie()
    .map((c) => c.split(';')[0])
    .join('; ');
  const query = new URLSearchParams({
    state: consent.searchParams.get('state')!,
    code: `account:${email}`,
  });
  const callback = await fetch(
    `${api}/api/integrations/google/callback?${query}`,
    {
      headers: { Authorization: `Bearer ${token}`, Cookie: cookie },
      redirect: 'manual',
    }
  );
  const id = new URLSearchParams(
    callback.headers.get('location')!.split('#')[1]
  ).get('connection');
  if (!id)
    throw new Error(`Connecting failed: ${callback.headers.get('location')}`);
  return { id, organizationId: form.organization.id };
}

export const sheetStep = (
  connectionId?: string,
  spreadsheetName = 'Leads'
): Step => ({
  type: 'action',
  data: {
    actionType: 'google-sheets',
    config: {
      type: 'google-sheets',
      ...(connectionId ? { connectionId } : {}),
      spreadsheetName,
    },
  },
});

// ─── Canvas ──────────────────────────────────────────────────────────────────

/** Every card but End carries its step type; a type may be on the canvas more than once. */
export const stepCard = (on: Page, type: string) =>
  on.locator(
    `[data-testid="automation-node-card"][data-step-type="${type}"]`
  );

export const stepSettings = (on: Page) =>
  on.getByTestId('automation-node-config-panel');

export async function expectCanvas(on: Page) {
  await expect(on.getByTestId('automation-canvas')).toBeVisible({
    timeout: 45_000,
  });
  await expect(on.getByTestId('automation-node-card').first()).toBeVisible();
}

/** Brings every card into view, as adding a step zooms in on the new one. */
export async function showWholeCanvas(on: Page) {
  // The zoom to a new step is animated and would undo this.
  await on.waitForTimeout(500);
  await on.locator('.react-flow__controls-fitview').click();
}

/** Opens a step's settings, or leaves them open. */
export async function openStep(on: Page, type: string) {
  const card = stepCard(on, type);
  await expect(card).toBeVisible({ timeout: 15_000 });
  const isOpen = await card.evaluate((element) =>
    element.closest('.react-flow__node')!.classList.contains('selected')
  );
  if (!isOpen) {
    await showWholeCanvas(on);
    await card.click();
  }
  await expect(stepSettings(on)).toBeVisible({ timeout: 10_000 });
}

export async function closeStep(on: Page) {
  await stepSettings(on).getByRole('button', { name: 'Close panel' }).click();
}
