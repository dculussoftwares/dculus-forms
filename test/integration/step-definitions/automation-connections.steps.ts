import { Given, When, Then } from '@cucumber/cucumber';
import { randomUUID } from 'crypto';
import { CustomWorld } from '../support/world';
import { expectDefined, expectEqual } from '../utils/expect-helper';

/** Connected accounts: visibility, use in a step, removal. The account itself is inserted directly: OAuth needs a real provider. */

const request = async (world: CustomWorld, query: string, variables: Record<string, unknown>): Promise<any> => {
  expectDefined(world.authToken, 'Auth token must be available for GraphQL requests');
  const response = await world.authUtils.graphqlRequest(query, variables, world.authToken!);
  if (response.data.errors) {
    const error = response.data.errors[0];
    throw new Error(`${error.message} [${error.extensions?.code}]`);
  }
  return response.data.data;
};

const attempt = async (world: CustomWorld, work: () => Promise<unknown>) => {
  world.lastOperationError = undefined;
  try {
    await work();
  } catch (error: any) {
    world.lastOperationError = error.message;
  }
};

const connectionId = (world: CustomWorld): string => world.getSharedTestData('connectionId');

const listConnections = async (world: CustomWorld): Promise<any[]> => {
  const query = `query ($organizationId: ID!) { connections(organizationId: $organizationId) { id accountEmail } }`;
  return (await request(world, query, { organizationId: world.getSharedTestData('connectionOrganizationId') })).connections;
};

const saveDraft = async (world: CustomWorld, changes: Record<string, unknown> = {}) => {
  const automation = world.getSharedTestData('automation');
  const { draftRevision } = (
    await request(world, `query ($id: ID!) { automation(id: $id) { draftRevision } }`, { id: automation.id })
  ).automation;
  const config = {
    connectionId: connectionId(world),
    spreadsheetName: 'Leads',
    spreadsheetId: 'someone-elses-file',
    googleToken: { accessToken: 'injected-token' },
    ...changes,
  };
  const graph = {
    nodes: [
      { id: 'trigger-1', type: 'trigger', data: { triggerType: 'form.submitted' } },
      { id: 'sheet-1', type: 'action', data: { actionType: 'google-sheets', config } },
      { id: 'end-1', type: 'end', data: {} },
    ],
    edges: [
      { id: 'e1', source: 'trigger-1', target: 'sheet-1' },
      { id: 'e2', source: 'sheet-1', target: 'end-1' },
    ],
  };
  const mutation = `
    mutation ($id: ID!, $graph: JSON, $baseRevision: Int!) {
      saveAutomationDraft(id: $id, graph: $graph, baseRevision: $baseRevision) { __typename }
    }
  `;
  await request(world, mutation, { id: automation.id, graph, baseRevision: draftRevision });
};

const share = (world: CustomWorld, shared = true) =>
  request(world, `mutation ($id: ID!, $shared: Boolean!) { setConnectionShared(id: $id, shared: $shared) { shared } }`, {
    id: connectionId(world),
    shared,
  });

Given('{string} has connected the Google account {string}', async function (this: CustomWorld, email: string, account: string) {
  const user = await this.prisma.user.findUniqueOrThrow({ where: { email } });
  const automation = this.getSharedTestData('automation');
  const id = randomUUID();
  await this.prisma.connection.create({
    data: {
      id,
      organizationId: automation.organizationId,
      provider: 'google',
      accountEmail: account,
      connectedById: user.id,
      credentials: { accessToken: 'test-access', refreshToken: 'test-refresh', expiresAt: '2099-01-01T00:00:00.000Z' },
    },
  });
  this.setSharedTestData('connectionId', id);
  this.setSharedTestData('connectionOrganizationId', automation.organizationId);
  // Runs in the Background, before any switch, so this is still the owner.
  this.setSharedTestData('ownerToken', this.authToken);
});

When('I switch back to the organization owner', function (this: CustomWorld) {
  this.authToken = this.getSharedTestData('ownerToken');
});

Then(/^I should see (\d+) connected accounts?$/, async function (this: CustomWorld, count: string) {
  expectEqual((await listConnections(this)).length, Number(count), 'Number of visible accounts');
});

When('I try to list the connected accounts', async function (this: CustomWorld) {
  await attempt(this, () => listConnections(this));
});

When('I save a draft with a spreadsheet step using the connected account', async function (this: CustomWorld) {
  await saveDraft(this);
});

When('I try to save a draft with a spreadsheet step using the connected account', async function (this: CustomWorld) {
  await attempt(this, () => saveDraft(this));
});

Then('the saved draft should hold the account but no token or file', async function (this: CustomWorld) {
  const { id } = this.getSharedTestData('automation');
  const { draftGraph } = await this.prisma.automation.findUniqueOrThrow({ where: { id } });
  const config = (draftGraph as any).nodes.find((node: any) => node.id === 'sheet-1').data.config;
  expectEqual(
    JSON.stringify(Object.entries(config).sort()),
    JSON.stringify([
      ['connectionId', connectionId(this)],
      ['spreadsheetName', 'Leads'],
    ]),
    'Stored step config'
  );
});

When('I share the connected account', async function (this: CustomWorld) {
  await share(this);
});

When('I stop sharing the connected account', async function (this: CustomWorld) {
  await share(this, false);
});

When('I try to share the connected account', async function (this: CustomWorld) {
  await attempt(this, () => share(this));
});

When('I try to get a picker token for the connected account', async function (this: CustomWorld) {
  await attempt(this, () => request(this, `query ($id: ID!) { connectionPickerToken(id: $id) }`, { id: connectionId(this) }));
});

When('I try to remove the connected account', async function (this: CustomWorld) {
  await attempt(this, () => request(this, `mutation ($id: ID!) { deleteConnection(id: $id) }`, { id: connectionId(this) }));
});

When('I discard the automation draft for the account test', async function (this: CustomWorld) {
  const { id } = this.getSharedTestData('automation');
  await request(this, `mutation ($id: ID!) { discardAutomationDraft(id: $id) { __typename } }`, { id });
});

Then('the connected account should be gone', async function (this: CustomWorld) {
  expectEqual(this.lastOperationError, undefined, 'Removing the account should succeed');
  expectEqual(await this.prisma.connection.count({ where: { id: connectionId(this) } }), 0, 'Remaining accounts');
});

When('I try to add earlier responses to the spreadsheet step', async function (this: CustomWorld) {
  const { id } = this.getSharedTestData('automation');
  const mutation = `mutation ($automationId: ID!) { startAutomationBackfill(automationId: $automationId, nodeId: "sheet-1") { id } }`;
  await attempt(this, () => request(this, mutation, { automationId: id }));
});

When('I try to save a draft whose spreadsheet folder is not readable', async function (this: CustomWorld) {
  await attempt(this, () => saveDraft(this, { destinationFolder: { id: ['folder'], name: 'Folder' } }));
});

When(
  'the connected account is removed while a draft using it is saved, {int} times',
  { timeout: 60000 },
  async function (this: CustomWorld, rounds: number) {
    const { id } = this.getSharedTestData('automation');
    const account = await this.prisma.connection.findUniqueOrThrow({ where: { id: connectionId(this) } });
    const orphaned: number[] = [];
    for (let round = 0; round < rounds; round += 1) {
      await request(this, `mutation ($id: ID!) { discardAutomationDraft(id: $id) { __typename } }`, { id });
      await this.prisma.connection.upsert({ where: { id: account.id }, create: account as any, update: {} });
      const results = await Promise.allSettled([
        saveDraft(this),
        request(this, `mutation ($id: ID!) { deleteConnection(id: $id) }`, { id: account.id }),
      ]);
      const refusals = results.flatMap((result) => (result.status === 'rejected' ? [String(result.reason.message)] : []));
      const unexpected = refusals.filter((message) => !/CONNECTION_(IN_USE|NOT_FOUND|NOT_ALLOWED)/.test(message));
      if (refusals.length === results.length || unexpected.length > 0) throw new Error(`Round ${round}: ${refusals.join('; ')}`);
      const { draftGraph } = await this.prisma.automation.findUniqueOrThrow({ where: { id } });
      const isNamed = JSON.stringify(draftGraph ?? null).includes(account.id);
      const exists = (await this.prisma.connection.count({ where: { id: account.id } })) > 0;
      if (isNamed && !exists) orphaned.push(round);
    }
    this.setSharedTestData('orphanedRounds', orphaned);
  }
);

Then('no draft should ever have named a removed account', function (this: CustomWorld) {
  expectEqual(this.getSharedTestData('orphanedRounds').length, 0, 'Drafts naming a removed account');
});
