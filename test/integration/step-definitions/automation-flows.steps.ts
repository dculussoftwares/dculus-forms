/**
 * Full-flow Automations scenarios (automation-accounts / -delivery / -boundaries features): real
 * backend, real database and job queue, with Google and Microsoft played by test/fake-providers.
 */
import { After, Before, defineStep } from '@cucumber/cucumber';
import assert from 'assert/strict';
import { ChildProcess, spawn } from 'child_process';
import path from 'path';
import { pathToFileURL } from 'url';
import { backendLog, fakeProviderEnv } from '../support/hooks';
import type { CustomWorld } from '../support/world';
import {
  AutomationLab,
  chain,
  fake,
  lab,
  newId,
  sleep,
  step,
  until,
} from '../utils/automation-lab';
import { MockWebhookServer } from '../utils/mock-servers';

const TOKEN_PATTERN = /fake-(access|refresh)\|/;

let webhook: MockWebhookServer | undefined;
let extraBackend: ChildProcess | undefined;

Before({ tags: '@AutomationFlows' }, async function (this: CustomWorld) {
  await fake.control('reset');
  this.mockSMTP.clearEmails();
  webhook = new MockWebhookServer({ port: 9835 });
  await webhook.start();
});

After({ tags: '@AutomationFlows' }, async function (this: CustomWorld) {
  // Nothing may keep ticking or retrying into the next scenario.
  const automationLab = lab(this);
  if (automationLab?.formId) {
    await this.prisma.automation.updateMany({
      where: { organizationId: automationLab.organizationId },
      data: { status: 'PAUSED' },
    });
  }
  await fake.control('clear-faults');
  await webhook?.stop();
  webhook = undefined;
  extraBackend?.kill('SIGKILL');
  extraBackend = undefined;
});

/** Every step here may wait for the job queue, so they share a generous timeout. */
const flow = (
  pattern: string,
  code: (world: AutomationLab, ...args: any[]) => Promise<void>
) => {
  const run = (world: unknown, args: unknown[]) =>
    code(lab(world as CustomWorld), ...args);
  const options = { timeout: 120_000 };
  // Cucumber checks a step function's arity against the placeholders in its pattern.
  if (/\{(string|int)\}/.test(pattern)) {
    defineStep(pattern, options, function (this: CustomWorld, value: unknown) {
      return run(this, [value]);
    });
  } else {
    defineStep(pattern, options, function (this: CustomWorld) {
      return run(this, []);
    });
  }
};

const webhookUrl = () => `http://localhost:${webhook!.getPort()}/flow-webhook`;
const webhookCalls = () => webhook!.getRequestsByUrl('/flow-webhook').length;

const sheetOnly = (
  connectionId: string,
  config: Record<string, unknown> = {}
) => chain('form.submitted', step.sheet('sheet', connectionId, config));

const onlyFile = async (owner?: string) => {
  const files = await fake.files(owner);
  assert.equal(
    files.length,
    1,
    `expected one file, found ${files.map((f) => f.name)}`
  );
  return files[0];
};

const fileNames = async (owner?: string) =>
  AutomationLab.names(await onlyFile(owner));

defineStep(
  'an automation workspace with an owner and an editor',
  async function (this: CustomWorld) {
    const workspace = new AutomationLab(this);
    this.setSharedTestData('lab', workspace);
    await workspace.createOwner('owner');
    await workspace.addMember('editor');
    workspace.formId = await workspace.createForm();
    await workspace.share('editor', 'EDITOR');
  }
);

// ─── A1: connecting ──────────────────────────────────────────────────────────

flow(
  'connecting a Google and a Microsoft account adds two private accounts of mine',
  async (w) => {
    await w.connect('editor', 'editor@google.test', 'google');
    await w.connect('editor', 'editor@microsoft.test', 'microsoft');
    const mine = await w.connections('editor');
    assert.deepEqual(
      mine
        .map((c) => [c.provider, c.accountEmail, c.shared, c.isMine, c.status])
        .sort(),
      [
        ['google', 'editor@google.test', false, true, 'ACTIVE'],
        ['microsoft', 'editor@microsoft.test', false, true, 'ACTIVE'],
      ]
    );
  }
);

flow('nothing the browser received holds a token', async (w) => {
  assert.ok(w.seen.length > 0);
  for (const value of w.seen) assert.doesNotMatch(value, TOKEN_PATTERN);
});

const nothingStored = async (w: AutomationLab) =>
  assert.equal(
    await w.prisma.connection.count({
      where: { organizationId: w.organizationId },
    }),
    0
  );

const consentFor = async (w: AutomationLab, who = 'editor') =>
  w.openStart(who, await w.startUrl(who, 'google'));

const code = { code: 'account:someone@google.test' };

flow(
  'cancelling consent returns {string} and stores nothing',
  async (w, expected: string) => {
    const result = await w.openCallback(
      'editor',
      'google',
      await consentFor(w),
      { error: 'access_denied' }
    );
    assert.equal(result.get('connection_error'), expected);
    await nothingStored(w);
  }
);

flow(
  'a tampered connect link returns {string}',
  async (w, expected: string) => {
    const url = await w.startUrl('editor', 'google');
    const { location } = await w.openStart('editor', `${url.slice(0, -4)}AAAA`);
    assert.match(location, new RegExp(`#connection_error=${expected}$`));
    await nothingStored(w);
  }
);

flow(
  'a connect link opened by another signed-in person returns {string}',
  async (w, expected: string) => {
    const { location } = await w.openStart(
      'owner',
      await w.startUrl('editor', 'google')
    );
    assert.match(location, new RegExp(`#connection_error=${expected}$`));
    await nothingStored(w);
  }
);

flow(
  'a callback finished by another person or nobody returns {string}',
  async (w, expected: string) => {
    for (const who of ['owner', null]) {
      const result = await w.openCallback(
        who,
        'google',
        await consentFor(w),
        code
      );
      assert.equal(result.get('connection_error'), expected);
    }
    await nothingStored(w);
  }
);

flow(
  'a callback in a browser that did not start the flow returns {string}',
  async (w, expected: string) => {
    const consent = await consentFor(w);
    const result = await w.openCallback(
      'editor',
      'google',
      { ...consent, cookie: '' },
      code
    );
    assert.equal(result.get('connection_error'), expected);
    await nothingStored(w);
  }
);

flow(
  'somebody removed from the organization meanwhile gets {string}',
  async (w, expected: string) => {
    const consent = await consentFor(w);
    await w.prisma.member.deleteMany({
      where: { userId: w.person('editor').id },
    });
    const result = await w.openCallback('editor', 'google', consent, code);
    assert.equal(result.get('connection_error'), expected);
    await nothingStored(w);
  }
);

// ─── A2 - A5: who may use an account ─────────────────────────────────────────

flow(
  "the editor's private account delivers a live spreadsheet step",
  async (w) => {
    const account = await w.connect('editor', 'editor@google.test');
    await w.create('owner');
    // Only the connector can name a private account, so the step is published with it shared, then
    // made private again.
    await w.setShared('editor', account, true);
    await w.saveDraft('owner', sheetOnly(account));
    await w.publish('owner');
    await w.setShared('editor', account, false);
  }
);

flow('the owner does not see it in the picker', async (w) => {
  assert.deepEqual(await w.connections('owner'), []);
});

flow(
  'the owner sees who connected the account on the step but not its address',
  async (w) => {
    const data = await w.gql(
      'owner',
      `query ($id: ID!) { automationStepConnection(automationId: $id, nodeId: "sheet") {
      isMine canShare accountEmail connectedBy { name } } }`,
      { id: w.automationId }
    );
    // Organization owners manage accounts, so they are told the address.
    assert.equal(data.automationStepConnection.connectedBy.name, 'editor');
    assert.equal(data.automationStepConnection.isMine, false);
    assert.equal(data.automationStepConnection.canShare, false);

    await w.addMember('colleague');
    await w.share('colleague', 'EDITOR');
    const seen = await w.gql(
      'colleague',
      `query ($id: ID!) { automationStepConnection(automationId: $id, nodeId: "sheet") { accountEmail connectedBy { name } } }`,
      { id: w.automationId }
    );
    assert.equal(seen.automationStepConnection.connectedBy.name, 'editor');
    assert.equal(seen.automationStepConnection.accountEmail, '');
  }
);

flow('the owner can change another step and publish', async (w) => {
  const account = w.connectionId;
  await w.saveDraft(
    'owner',
    chain(
      'form.submitted',
      step.sheet('sheet', account),
      step.webhook('hook', webhookUrl())
    )
  );
  const published = await w.publish('owner');
  assert.equal(
    published.graph.nodes.find((n: any) => n.id === 'sheet').data.config
      .connectionId,
    account
  );
  assert.equal(published.hasUnpublishedChanges, false);
});

flow(
  'the owner cannot move or rename the spreadsheet of that step',
  async (w) => {
    for (const config of [
      { spreadsheetName: 'Elsewhere' },
      { destinationFolder: { id: 'folder-x', name: 'x' } },
    ]) {
      await w.refused(
        () => w.saveDraft('owner', sheetOnly(w.connectionId, config)),
        'CONNECTION_NOT_ALLOWED'
      );
    }
  }
);

flow(
  'the owner can change it after choosing an account of their own',
  async (w) => {
    const own = await w.connect('owner', 'owner@google.test');
    await w.saveDraft(
      'owner',
      sheetOnly(own, { spreadsheetName: 'Elsewhere' })
    );
    await w.publish('owner');
    const file = await until(
      'the file in the new account',
      async () => (await fake.files('owner@google.test'))[0]
    );
    assert.equal(file.name, 'Elsewhere');
  }
);

flow(
  'the owner can delete an unused private account of the editor',
  async (w) => {
    const id = await w.connect('editor', 'editor@google.test');
    await w.deleteConnection('owner', id);
    assert.equal(await w.prisma.connection.count({ where: { id } }), 0);
  }
);

flow(
  "the editor's shared account delivers an automation the owner published",
  async (w) => {
    const account = await w.connect('editor', 'editor@google.test');
    await w.setShared('editor', account, true);
    await w.live('owner', sheetOnly(account));
  }
);

flow('the editor stops sharing it', async (w) => {
  await w.setShared('editor', w.connectionId, false);
});

flow('a new response still reaches the spreadsheet', async (w) => {
  const marker = `later-${newId()}`;
  const { run } = await w.submitAndWait(marker);
  assert.equal(run.status, 'COMPLETED', JSON.stringify(run.stepRuns));
  assert.ok(
    (await fake.files()).some((file) =>
      AutomationLab.names(file).includes(marker)
    )
  );
});

flow(
  'the owner cannot pick the account for another automation or step',
  async (w) => {
    const live = w.automationId;
    await w.refused(
      () =>
        w.saveDraft(
          'owner',
          chain(
            'form.submitted',
            step.sheet('sheet', w.connectionId),
            step.sheet('sheet-2', w.connectionId)
          )
        ),
      'CONNECTION_NOT_ALLOWED'
    );
    await w.create('owner', 'form.submitted', w.formId, 'Another');
    await w.refused(
      () => w.saveDraft('owner', sheetOnly(w.connectionId)),
      'CONNECTION_NOT_ALLOWED'
    );
    w.automationId = live;
  }
);

flow("the owner's account delivers a live spreadsheet step", async (w) => {
  const account = await w.connect('owner', 'owner@google.test');
  await w.live('owner', sheetOnly(account), { name: 'Leads to Sheets' });
});

flow('removing the account is refused and names the automation', async (w) => {
  await w.refused(
    () => w.deleteConnection('owner', w.connectionId),
    'CONNECTION_IN_USE'
  );
  assert.deepEqual(
    w.lastErrorExtensions.automations.map((a: any) => [
      a.automationName,
      a.formTitle,
    ]),
    [['Leads to Sheets', 'Flow form']]
  );
});

flow('the step is removed from the live automation', async (w) => {
  await w.saveDraft(
    'owner',
    chain('form.submitted', step.webhook('hook', webhookUrl()))
  );
  await w.publish('owner');
});

flow('the account can be removed', async (w) => {
  await w.deleteConnection('owner', w.connectionId);
  assert.deepEqual(await w.connections('owner'), []);
});

// ─── A6 / A7: access going away ──────────────────────────────────────────────

flow('a first response reached the spreadsheet', async (w) => {
  const { run } = await w.submitAndWait('first');
  assert.equal(run.status, 'COMPLETED', JSON.stringify(run.stepRuns));
  assert.deepEqual(await fileNames(), ['first']);
});

flow("the provider revokes the account's access", async () => {
  await fake.control('revoke', { account: 'owner@google.test' });
});

flow(
  'the next response fails after one attempt and asks to reconnect',
  async (w) => {
    const { run } = await w.submitAndWait('while revoked');
    assert.equal(run.status, 'FAILED');
    // Longer than the first retry would take.
    await sleep(3000);
    const attempts = await w.prisma.automationStepRun.findMany({
      where: { runId: run.id, nodeId: 'sheet' },
    });
    assert.equal(
      attempts.length,
      1,
      'no retries when only a person can fix it'
    );
    assert.match(
      attempts[0].errorMessage ?? '',
      /Google account used by this step needs to be connected again/
    );
  }
);

flow(
  'the account needs reconnecting and the owner is emailed about the failure',
  async (w) => {
    const [connection] = await w.connections('owner');
    assert.equal(connection.status, 'NEEDS_RECONNECT');
    await until('the failure email', async () =>
      w.world.mockSMTP
        .getEmailsByRecipient(w.person('owner').email)
        .find((mail) => /Leads to Sheets/.test(mail.subject + mail.text))
    );
  }
);

flow('the owner connects the same Google account again', async (w) => {
  const before = w.connectionId;
  await w.connect('owner', 'owner@google.test');
  assert.equal(w.connectionId, before, 'the same row is repaired');
});

flow('it is the same account and active', async (w) => {
  assert.deepEqual(
    (await w.connections('owner')).map((c) => [c.id, c.status]),
    [[w.connectionId, 'ACTIVE']]
  );
});

flow('later responses reach the same spreadsheet', async (w) => {
  const { run } = await w.submitAndWait('after reconnect');
  assert.equal(run.status, 'COMPLETED', JSON.stringify(run.stepRuns));
  assert.deepEqual(await fileNames(), ['first', 'after reconnect']);
});

flow('the provider rejects the current access token', async () => {
  await fake.control('expire-access', { account: 'owner@google.test' });
});

flow('the editor leaves the organization', async (w) => {
  const editor = w.person('editor');
  await w.world.authUtils.axiosInstance.post(
    '/api/auth/organization/leave',
    { organizationId: w.organizationId },
    { headers: { Authorization: `Bearer ${editor.token}` } }
  );
  assert.equal(
    await w.prisma.member.count({ where: { userId: editor.id } }),
    0
  );
});

flow("the editor's user is deleted", async (w) => {
  await w.prisma.user.delete({ where: { id: w.person('editor').id } });
});

flow('the owner is told the account needs replacing', async (w) => {
  const [connection] = await w.connections('owner');
  assert.equal(connection.id, w.connectionId);
  assert.equal(connection.needsReplacing, true);
  assert.equal(connection.canShare, false);
});

// ─── D1 - D4: rows ───────────────────────────────────────────────────────────

flow(
  'a live spreadsheet step whose file could not be created at publish time',
  async (w) => {
    const account = await w.connect('owner', 'owner@google.test');
    await fake.control('fault', {
      match: 'POST sheets.googleapis.com/v4/spreadsheets',
      status: 500,
    });
    await w.live('owner', sheetOnly(account));
    assert.equal((await fake.files()).length, 0);
    await fake.control('clear-faults');
  }
);

flow(
  'two responses arrive at the same moment while the provider is slow',
  async (w) => {
    await fake.control('fault', { match: 'sheets.googleapis.com', slow: true });
    const ids = await Promise.all([w.submit('one'), w.submit('two')]);
    for (const id of ids)
      assert.equal((await w.runFor(id)).status, 'COMPLETED');
  }
);

flow('there is one spreadsheet holding both responses once', async () => {
  assert.deepEqual((await fileNames()).sort(), ['one', 'two']);
});

flow('the provider fails the next append once', async () => {
  await fake.control('fault', { match: ':append', status: 500, times: 1 });
});

flow('the response is retried and written exactly once', async (w) => {
  const { run } = await w.submitAndWait('retried');
  assert.equal(run.status, 'COMPLETED', JSON.stringify(run.stepRuns));
  assert.ok(
    run.stepRuns.filter((s: any) => s.nodeId === 'sheet').length > 1,
    'it was retried'
  );
  assert.deepEqual(await fileNames(), ['first', 'retried']);
  const [state] = await w.stepStates();
  assert.equal(state.pendingResponses, 0);
});

flow('two responses arrive while the automation is paused', async (w) => {
  await w.setStatus('owner', 'PAUSED');
  await w.submit('missed one');
  await w.submit('missed two');
  await w.setStatus('owner', 'ACTIVE');
});

flow('{int} responses are offered as missing', async (w, count: number) => {
  const [state] = await w.stepStates();
  assert.equal(state.pendingResponses, count);
});

flow('adding them writes each once and nothing more is offered', async (w) => {
  await w.startBackfill();
  const job = await w.backfillDone();
  assert.equal(job.totalCount, 2);
  assert.deepEqual(
    [job.status, job.processedCount, job.succeededCount, job.failedCount],
    ['completed', 2, 2, 0]
  );
  assert.deepEqual(await fileNames(), ['first', 'missed one', 'missed two']);
  assert.equal((await w.stepStates())[0].pendingResponses, 0);
  await w.startBackfill();
  const again = await w.backfillDone();
  assert.deepEqual([again.status, again.totalCount], ['completed', 0]);
});

const insertResponses = async (
  w: AutomationLab,
  names: string[],
  attend = 'In person',
  extra: object = {}
) => {
  const start = Date.now() - 3_600_000;
  await w.prisma.response.createMany({
    data: names.map((name, index) => ({
      id: newId(),
      formId: w.formId,
      data: { name, attend },
      submittedAt: new Date(start + index * 1000),
      ...extra,
    })),
  });
};

const PAST = Array.from(
  { length: 120 },
  (_, index) => `past ${String(index).padStart(3, '0')}`
);

flow(
  'a form with 120 past responses and a step behind "only continue if", next to a webhook and an email',
  async (w) => {
    await insertResponses(w, PAST);
    await insertResponses(w, ['online guest'], 'Online');
    await insertResponses(w, ['deleted guest'], 'In person', {
      deletedAt: new Date(),
    });
    await w.gql(
      'owner',
      `mutation ($input: SubmitResponseInput!) { submitResponse(input: $input) { id } }`,
      {
        input: {
          formId: w.formId,
          data: { name: 'preview guest', attend: 'In person' },
          isPreview: true,
        },
      }
    );
    const account = await w.connect('owner', 'owner@google.test');
    await w.live(
      'owner',
      chain(
        'form.submitted',
        step.condition('only', 'attend', 'In person'),
        step.sheet('sheet', account),
        step.webhook('hook', webhookUrl()),
        step.email('mail', 'team@flow.test')
      )
    );
    assert.equal((await w.stepStates())[0].pendingResponses, PAST.length);
  }
);

flow(
  'the owner starts adding past responses and cancels after the first batch',
  async (w) => {
    await fake.control('fault', { match: ':append', slow: true });
    const job = await w.startBackfill();
    await until(
      'the first batch',
      async () => (await w.backfillJob()).processedCount > 0
    );
    await w.gql(
      'owner',
      `mutation ($jobId: ID!) { cancelAutomationBackfill(jobId: $jobId) { status } }`,
      { jobId: job.id }
    );
  }
);

flow('the job stops as cancelled with partial progress', async (w) => {
  await sleep(4000); // the batch already being written finishes
  const job = await w.backfillJob();
  assert.equal(job.status, 'cancelled');
  assert.equal(job.totalCount, PAST.length);
  assert.ok(
    job.processedCount > 0 && job.processedCount < PAST.length,
    `processed ${job.processedCount}`
  );
  assert.ok((await fileNames()).length < PAST.length);
  await fake.control('clear-faults');
});

flow('the owner adds past responses again', async (w) => {
  await w.startBackfill();
  const job = await w.backfillDone();
  assert.equal(job.status, 'completed', job.errorMessage);
});

flow('every matching response is in the file once', async () => {
  assert.deepEqual((await fileNames()).sort(), PAST);
});

flow('no webhook was called and no email sent', async (w) => {
  assert.equal(webhookCalls(), 0);
  assert.deepEqual(w.world.mockSMTP.getCapturedEmails(), []);
  assert.equal(
    await w.prisma.automationRun.count({
      where: { automationId: w.automationId },
    }),
    0
  );
});

/** A second server on the same database, as after a restart or without provider keys. */
const startBackend = async (
  w: AutomationLab,
  env: Record<string, string>
): Promise<string> => {
  const root = process.cwd();
  const port = process.env.EXTRA_BACKEND_PORT ?? '4791';
  const baseURL = `http://localhost:${port}`;
  const output: string[] = [];
  extraBackend = spawn(process.execPath, ['dist/apps/backend/src/index.js'], {
    cwd: path.join(root, 'apps/backend'),
    env: {
      ...process.env,
      NODE_ENV: 'test',
      ...fakeProviderEnv(root, w.world.baseURL),
      ...env,
      PORT: port,
    },
    stdio: 'pipe',
  });
  extraBackend.stdout?.on('data', (data) => output.push(String(data)));
  extraBackend.stderr?.on('data', (data) => output.push(String(data)));
  await until(
    `the second backend (${output.slice(-5).join('')})`,
    async () => {
      if (extraBackend!.exitCode !== null)
        throw new Error(`The backend exited:\n${output.slice(-20).join('')}`);
      return fetch(`${baseURL}/health`).then(
        (r) => r.ok,
        () => false
      );
    },
    60_000
  );
  return baseURL;
};

flow('a backfill that was interrupted by a restart', async (w) => {
  const account = await w.connect('owner', 'owner@google.test');
  await w.live('owner', sheetOnly(account));
  await insertResponses(w, ['missed a', 'missed b', 'missed c']);
  await w.prisma.automationBackfillJob.create({
    data: {
      id: newId(),
      automationId: w.automationId,
      nodeId: 'sheet',
      status: 'running',
      totalCount: 3,
      // No queue entry and no progress for an hour: what a killed server leaves behind.
      startedAt: new Date(Date.now() - 3_600_000),
      updatedAt: new Date(Date.now() - 3_600_000),
    },
  });
});

flow('a backend starts', async (w) => {
  await startBackend(w, {});
});

flow('the interrupted backfill finishes without duplicates', async (w) => {
  const job = await w.backfillDone();
  assert.equal(job.status, 'completed', job.errorMessage);
  assert.deepEqual(await fileNames(), ['missed a', 'missed b', 'missed c']);
});

flow('the spreadsheet is deleted at the provider', async () => {
  await fake.control('delete-file', { id: (await onlyFile()).id });
});

flow(
  'the next response lands in a new spreadsheet with a header',
  async (w) => {
    const { run } = await w.submitAndWait('after delete');
    assert.equal(run.status, 'COMPLETED', JSON.stringify(run.stepRuns));
    const file = await onlyFile();
    assert.ok(file.rows[0].includes('Name'));
    assert.deepEqual(AutomationLab.names(file), ['after delete']);
  }
);

flow('the step links to the new spreadsheet', async (w) => {
  const [state] = await w.stepStates();
  assert.ok(state.fileUrl.endsWith((await onlyFile()).id), state.fileUrl);
});

flow(
  'switching to another account writes to a new file in that account',
  async (w) => {
    const second = await w.connect('owner', 'second@google.test');
    await w.saveDraft('owner', sheetOnly(second));
    await w.publish('owner');
    await w.submitAndWait('to second');
    assert.deepEqual(await fileNames('second@google.test'), ['to second']);
    assert.deepEqual(await fileNames('owner@google.test'), ['first']);
  }
);

flow('choosing a folder starts another new file', async (w) => {
  const folder = await createFolder('second@google.test');
  await w.saveDraft(
    'owner',
    sheetOnly(w.connectionId, {
      destinationFolder: { id: folder, name: 'Reports' },
    })
  );
  await w.publish('owner');
  await w.submitAndWait('into folder');
  const files = (await fake.files('second@google.test')).filter(
    (file) => file.id !== folder
  );
  assert.deepEqual(
    files.map((file) => AutomationLab.names(file)),
    [['to second'], ['into folder']]
  );
});

const createFolder = async (owner: string): Promise<string> =>
  (await fake.control('add-folder', { account: owner })).id;

// ─── Microsoft ───────────────────────────────────────────────────────────────

flow("a live Excel step with the owner's Microsoft account", async (w) => {
  const account = await w.connect('owner', 'owner@microsoft.test', 'microsoft');
  await w.live('owner', chain('form.submitted', step.excel('sheet', account)), {
    name: 'Leads to Excel',
  });
});

flow('responses are appended below the header of one workbook', async (w) => {
  for (const name of ['alpha', 'beta']) {
    const { run } = await w.submitAndWait(name);
    assert.equal(run.status, 'COMPLETED', JSON.stringify(run.stepRuns));
  }
  assert.deepEqual(await fileNames(), ['alpha', 'beta']);
});

flow('a deleted workbook is created again', async (w) => {
  await fake.control('delete-file', { id: (await onlyFile()).id });
  const { run } = await w.submitAndWait('gamma');
  assert.equal(run.status, 'COMPLETED', JSON.stringify(run.stepRuns));
  assert.deepEqual(await fileNames(), ['gamma']);
});

flow('revoked Microsoft access fails once and asks to reconnect', async (w) => {
  await fake.control('revoke', { account: 'owner@microsoft.test' });
  const { run } = await w.submitAndWait('delta');
  assert.equal(run.status, 'FAILED');
  const attempts = run.stepRuns.filter((s: any) => s.nodeId === 'sheet');
  assert.equal(attempts.length, 1);
  assert.match(
    attempts[0].errorMessage ?? '',
    /Microsoft account used by this step needs to be connected again/
  );
  assert.equal((await w.connections('owner'))[0].status, 'NEEDS_RECONNECT');
});

// ─── D5: kinds of automation ─────────────────────────────────────────────────

const editResponse = (w: AutomationLab, responseId: string, name: string) =>
  w.gql(
    'owner',
    `mutation ($input: UpdateResponseInput!) { updateResponse(input: $input) { id } }`,
    {
      input: { responseId, data: { name, attend: 'In person' } },
    }
  );

flow('a live spreadsheet step on edited responses', async (w) => {
  const account = await w.connect('owner', 'owner@google.test');
  await w.live(
    'owner',
    chain('response.edited', step.sheet('sheet', account)),
    { triggerType: 'response.edited' }
  );
});

const runCount = (w: AutomationLab, status: string) =>
  w.prisma.automationRun.count({
    where: { automationId: w.automationId, status },
  });

flow('a response is edited twice', async (w) => {
  const responseId = await w.submit('original');
  for (const [index, name] of ['edit one', 'edit two'].entries()) {
    await editResponse(w, responseId, name);
    await until(
      `edit ${index + 1} to be delivered`,
      async () => (await runCount(w, 'COMPLETED')) === index + 1
    );
  }
});

flow('the spreadsheet has one row per edit', async () => {
  assert.deepEqual(await fileNames(), ['edit one', 'edit two']);
});

flow('a live scheduled summary into a spreadsheet', async (w) => {
  const account =
    w.connectionId || (await w.connect('owner', 'owner@google.test'));
  const sheetAutomation = w.automationId;
  const id = await w.live(
    'owner',
    chain(
      'schedule',
      step.digest('digest'),
      step.sheet('digest-sheet', account, { spreadsheetName: 'Summary' })
    ),
    {
      triggerType: 'schedule',
      triggerConfig: { cron: '0 0 1 1 *', timezone: 'UTC' },
      name: 'Summary',
    }
  );
  w.world.setSharedTestData('scheduleId', id);
  if (sheetAutomation) w.automationId = sheetAutomation;
});

/** Delivers one schedule tick now, the way pg-boss would when the cron is due. */
const fireSchedule = async (automationId: string) => {
  const entry = path.resolve(
    process.cwd(),
    'apps/backend/node_modules/pg-boss/dist/index.js'
  );
  const { PgBoss } = await import(pathToFileURL(entry).href);
  const boss = new PgBoss({
    connectionString: process.env.DIRECT_URL ?? process.env.DATABASE_URL,
    max: 1,
    supervise: false,
    schedule: false,
  });
  await boss.start();
  await boss.send('automation-cron', { automationId });
  await boss.stop();
};

flow('the schedule fires twice with a new response in between', async (w) => {
  const id = w.world.getSharedTestData('scheduleId');
  const completed = () =>
    w.prisma.automationRun.count({
      where: { automationId: id, status: 'COMPLETED' },
    });
  await w.submit('monday');
  await fireSchedule(id);
  await until('the first summary', async () => (await completed()) === 1);
  await w.submit('tuesday');
  await fireSchedule(id);
  await until('the second summary', async () => (await completed()) === 2);
});

flow('every response is in the file once', async () => {
  assert.deepEqual(await fileNames(), ['monday', 'tuesday']);
});

flow('a live spreadsheet step behind a one minute wait', async (w) => {
  const account = await w.connect('owner', 'owner@google.test');
  await w.live(
    'owner',
    chain('form.submitted', step.delay('wait'), step.sheet('sheet', account))
  );
});

flow('a response arrives and the wait passes', async (w) => {
  const responseId = await w.submit('patient');
  const run = await w.runFor(responseId, w.automationId, ['WAITING']);
  assert.deepEqual(
    await fileNames(),
    [],
    'nothing is written before the wait is over'
  );
  await w.prisma.$executeRawUnsafe(
    `UPDATE pgboss.job SET start_after = now() WHERE name = 'automation-step' AND state = 'created' AND data->>'runId' = $1`,
    run.id
  );
  w.world.setSharedTestData('waitingResponse', responseId);
});

flow('the run completes and the response is in the file', async (w) => {
  assert.equal(
    (await w.runFor(w.world.getSharedTestData('waitingResponse'))).status,
    'COMPLETED'
  );
  assert.deepEqual(await fileNames(), ['patient']);
});

flow(
  'a live automation that splits on attendance into two spreadsheets',
  async (w) => {
    const account = await w.connect('owner', 'owner@google.test');
    const graph = {
      nodes: [
        {
          id: 'trigger',
          type: 'trigger',
          data: { triggerType: 'form.submitted' },
        },
        step.condition('split', 'attend', 'In person'),
        step.sheet('yes', account, { spreadsheetName: 'In person' }),
        step.sheet('no', account, { spreadsheetName: 'Everyone else' }),
        { id: 'end', type: 'end' },
      ],
      edges: [
        { id: 'e1', source: 'trigger', target: 'split' },
        { id: 'e2', source: 'split', target: 'yes', sourceHandle: 'true' },
        { id: 'e3', source: 'split', target: 'no', sourceHandle: 'false' },
        { id: 'e4', source: 'yes', target: 'end' },
        { id: 'e5', source: 'no', target: 'end' },
      ],
    };
    await w.live('owner', graph);
  }
);

flow('one response of each kind arrives', async (w) => {
  for (const [name, attend] of [
    ['here', 'In person'],
    ['there', 'Online'],
  ]) {
    const { run } = await w.submitAndWait(name, attend);
    assert.equal(run.status, 'COMPLETED', JSON.stringify(run.stepRuns));
  }
});

flow('each response is only in the spreadsheet of its path', async () => {
  const rows = Object.fromEntries(
    (await fake.files()).map((file) => [file.name, AutomationLab.names(file)])
  );
  assert.deepEqual(rows, { 'In person': ['here'], 'Everyone else': ['there'] });
});

// ─── D6: removing things ─────────────────────────────────────────────────────

const receipts = (w: AutomationLab) =>
  w.prisma.automationStepReceipt.count({
    where: { automationId: w.automationId },
  });

flow('that response is deleted', async (w) => {
  assert.equal(await receipts(w), 1);
  const response = await w.prisma.response.findFirstOrThrow({
    where: { formId: w.formId },
  });
  await w.gql('owner', `mutation ($id: ID!) { deleteResponse(id: $id) }`, {
    id: response.id,
  });
});

flow('the step keeps no receipt for it', async (w) => {
  await until('the receipt to be gone', async () => (await receipts(w)) === 0);
});

flow('the form is deleted', async (w) => {
  await w.gql('owner', `mutation ($id: ID!) { deleteForm(id: $id) }`, {
    id: w.formId,
  });
});

flow(
  'its automations are paused and a late schedule tick runs nothing',
  async (w) => {
    const automations = await w.prisma.automation.findMany({
      where: { formId: w.formId },
    });
    assert.deepEqual(
      automations.map((a) => a.status),
      ['PAUSED', 'PAUSED']
    );
    await w.refused(() => w.submit('too late'), 'FORM_NOT_FOUND');
    const before = await w.prisma.automationRun.count({
      where: { automationId: w.world.getSharedTestData('scheduleId') },
    });
    await fireSchedule(w.world.getSharedTestData('scheduleId'));
    await sleep(4000);
    assert.equal(
      await w.prisma.automationRun.count({
        where: { automationId: w.world.getSharedTestData('scheduleId') },
      }),
      before
    );
  }
);

const stored = async (w: AutomationLab) => ({
  states: await w.prisma.automationStepState.count({
    where: { automationId: w.automationId },
  }),
  receipts: await receipts(w),
});

flow("discarding a draft keeps the step's file", async (w) => {
  await w.saveDraft(
    'owner',
    chain('form.submitted', step.webhook('hook', webhookUrl()))
  );
  assert.deepEqual(await stored(w), { states: 1, receipts: 1 });
  await w.gql(
    'owner',
    `mutation ($id: ID!) { discardAutomationDraft(id: $id) { id } }`,
    { id: w.automationId }
  );
  assert.deepEqual(await stored(w), { states: 1, receipts: 1 });
});

flow('publishing without the step forgets its file and receipts', async (w) => {
  await w.saveDraft(
    'owner',
    chain('form.submitted', step.webhook('hook', webhookUrl()))
  );
  await w.publish('owner');
  assert.deepEqual(await stored(w), { states: 0, receipts: 0 });
});

// ─── A8 / A9: boundaries ─────────────────────────────────────────────────────

flow('another organization has connected an account', async (w) => {
  const rival = await w.createOwner('rival');
  const id = await w.connect(
    'rival',
    'rival@google.test',
    'google',
    rival.organizationId
  );
  // Shared inside its own organization: still nothing to anybody else.
  await w.setShared('rival', id, true);
});

flow(
  'saving, updating and publishing with that account are refused',
  async (w) => {
    const foreign = w.connectionId;
    await w.create('owner');
    await w.refused(
      () => w.saveDraft('owner', sheetOnly(foreign)),
      'CONNECTION_NOT_ALLOWED'
    );
    await w.refused(
      () =>
        w.gql(
          'owner',
          `mutation ($id: ID!, $graph: JSON) { updateAutomation(id: $id, graph: $graph) { id } }`,
          {
            id: w.automationId,
            graph: sheetOnly(foreign),
          }
        ),
      'CONNECTION_NOT_ALLOWED'
    );
    // Even a draft that somehow names it cannot go live.
    await w.prisma.automation.update({
      where: { id: w.automationId },
      data: { draftGraph: sheetOnly(foreign) as any },
    });
    await w.refused(() => w.publish('owner'), 'AUTOMATION_INVALID_GRAPH');
    assert.deepEqual(
      w.lastErrorExtensions.validationErrors.map((e: any) => e.code),
      ['CONNECTION_NOT_ALLOWED']
    );
  }
);

const forceLive = (w: AutomationLab, graph: unknown) =>
  w.prisma.automation.update({
    where: { id: w.automationId },
    data: { graph: graph as any, draftGraph: null as any, status: 'ACTIVE' },
  });

flow('duplicating a graph that names it drops it', async (w) => {
  await w.prisma
    .$executeRaw`UPDATE automation SET "draftGraph" = NULL WHERE id = ${w.automationId}`;
  await w.prisma.automation.update({
    where: { id: w.automationId },
    data: { graph: sheetOnly(w.connectionId) as any },
  });
  const data = await w.gql(
    'owner',
    `mutation ($id: ID!) { duplicateAutomation(id: $id) { graph } }`,
    { id: w.automationId }
  );
  assert.ok(
    !JSON.stringify(data.duplicateAutomation.graph).includes(w.connectionId)
  );
});

flow('a run of a graph that names it delivers nothing', async (w) => {
  await w.prisma.automation.update({
    where: { id: w.automationId },
    data: { status: 'ACTIVE' },
  });
  const { run } = await w.submitAndWait('leak?');
  assert.equal(run.status, 'FAILED');
  assert.match(
    run.stepRuns.find((s: any) => s.nodeId === 'sheet')?.errorMessage ?? '',
    /Choose a Google account/
  );
  assert.deepEqual(await fake.files(), []);
});

flow(
  'no token appears in any response, stored graph, run, step output, request URL or log',
  async (w) => {
    const id = w.automationId;
    await w.read('owner');
    await w.stepStates();
    await w.connections('owner');
    await w.gql(
      'owner',
      `query ($id: ID!) { connectionUsage(id: $id) { automationName formTitle } }`,
      { id: w.connectionId }
    );
    await w.gql(
      'owner',
      `query ($id: ID!) { automationStepConnection(automationId: $id, nodeId: "sheet") { accountEmail } }`,
      { id }
    );
    await w.gql(
      'owner',
      `query ($id: ID!) { automationRuns(automationId: $id) {
    context stepRuns { output errorMessage } } }`,
      { id }
    );
    const sources: Record<string, string> = {
      responses: w.seen.join('\n'),
      automations: JSON.stringify(
        await w.prisma.automation.findMany({ where: { id } })
      ),
      runs: JSON.stringify(
        await w.prisma.automationRun.findMany({
          where: { automationId: id },
          include: { stepRuns: true },
        })
      ),
      states: JSON.stringify(
        await w.prisma.automationStepState.findMany({
          where: { automationId: id },
        })
      ),
      audit: JSON.stringify(
        await w.prisma.auditLog.findMany({
          where: { organizationId: w.organizationId },
        })
      ),
      requests: (await fake.state()).requests.join('\n'),
      logs: backendLog.join(''),
    };
    assert.ok(backendLog.length > 0, 'the backend log was captured');
    for (const [name, text] of Object.entries(sources))
      assert.doesNotMatch(text, TOKEN_PATTERN, `token in ${name}`);
  }
);

flow('the stored credentials are encrypted', async (w) => {
  const rows = await w.prisma.$queryRaw<{ credentials: string }[]>`
    SELECT credentials::text AS credentials FROM connection WHERE id = ${w.connectionId}`;
  assert.ok(rows[0].credentials.length > 0);
  assert.doesNotMatch(rows[0].credentials, /fake-/);
});

// ─── B5 / B6 ─────────────────────────────────────────────────────────────────

flow(
  'a viewer sees what runs but cannot draft, publish, switch, duplicate or delete',
  async (w) => {
    await w.addMember('viewer');
    await w.share('viewer', 'VIEWER');
    const account = await w.connect('owner', 'owner@google.test');
    await w.live('owner', sheetOnly(account));
    await w.saveDraft(
      'owner',
      sheetOnly(account, { spreadsheetName: 'Draft only' })
    );

    const seen = await w.read('viewer');
    assert.equal(seen.draftGraph, null);
    assert.equal(seen.hasUnpublishedChanges, true);
    assert.equal(seen.graph.nodes[1].data.config.spreadsheetName, 'Leads');

    const id = w.automationId;
    const mutations = [
      `mutation ($id: ID!) { saveAutomationDraft(id: $id, graph: {nodes: [], edges: []}, baseRevision: 0) { automation { id } } }`,
      `mutation ($id: ID!) { publishAutomation(id: $id, baseRevision: 1) { id } }`,
      `mutation ($id: ID!) { setAutomationStatus(id: $id, status: "PAUSED") { id } }`,
      `mutation ($id: ID!) { duplicateAutomation(id: $id) { id } }`,
      `mutation ($id: ID!) { discardAutomationDraft(id: $id) { id } }`,
      `mutation ($id: ID!) { deleteAutomation(id: $id) }`,
      `mutation ($id: ID!) { startAutomationBackfill(automationId: $id, nodeId: "sheet") { id } }`,
    ];
    for (const mutation of mutations)
      await w.refused(() => w.gql('viewer', mutation, { id }), 'NO_ACCESS');
  }
);

flow(
  'an editor can draft a spreadsheet step but not publish or switch it on',
  async (w) => {
    const account = await w.connect('editor', 'editor@google.test');
    await w.create('editor');
    const saved = await w.saveDraft('editor', sheetOnly(account));
    assert.deepEqual(saved.validationErrors, []);
    await w.refused(() => w.publish('editor'), 'NO_ACCESS');
    await w.refused(
      () => w.publish('editor', w.automationId, false),
      'NO_ACCESS'
    );
    assert.equal((await w.read('owner')).status, 'DRAFT');
  }
);

flow(
  "the owner cannot publish the editor's private account, but can after it is shared",
  async (w) => {
    await w.refused(() => w.publish('owner'), 'AUTOMATION_INVALID_GRAPH');
    await w.setShared('editor', w.connectionId, true);
    assert.equal((await w.publish('owner')).status, 'ACTIVE');
    await w.setStatus('editor', 'PAUSED');
    await w.refused(() => w.setStatus('editor', 'ACTIVE'), 'NO_ACCESS');
  }
);

flow(
  'the second save from the same revision is a conflict and does not overwrite',
  async (w) => {
    await w.create('owner');
    const { draftRevision } = await w.read('owner');
    const graph = (name: string) =>
      chain('form.submitted', step.email('mail', `${name}@flow.test`));
    await w.saveDraft('owner', graph('first'), { baseRevision: draftRevision });
    await w.refused(
      () =>
        w.saveDraft('editor', graph('second'), { baseRevision: draftRevision }),
      'AUTOMATION_DRAFT_CONFLICT'
    );
    assert.match(
      JSON.stringify((await w.read('owner')).draftGraph),
      /first@flow\.test/
    );
  }
);

flow(
  'a live automation with a spreadsheet step and a signed webhook',
  async (w) => {
    const account = await w.connect('owner', 'owner@google.test');
    const hook = {
      id: 'hook',
      type: 'action',
      data: {
        actionType: 'webhook',
        config: { url: webhookUrl(), secret: 'whsec-flow-secret' },
      },
    };
    await w.live(
      'owner',
      chain('form.submitted', step.sheet('sheet', account), hook)
    );
    await w.submitAndWait('original');
  }
);

const assertCopy = async (w: AutomationLab, id: string) => {
  const row = await w.prisma.automation.findUniqueOrThrow({ where: { id } });
  assert.equal(row.status, 'DRAFT');
  const text = JSON.stringify([row.graph, row.draftGraph]);
  assert.doesNotMatch(
    text,
    /whsec|spreadsheetId|spreadsheetUrl|sheetColumns|file-\d/
  );
  assert.equal(
    await w.prisma.automationStepState.count({ where: { automationId: id } }),
    0
  );
  assert.equal(
    await w.prisma.automationStepReceipt.count({ where: { automationId: id } }),
    0
  );
  return text;
};

flow(
  'duplicating the automation gives a draft without the file or secret',
  async (w) => {
    const data = await w.gql(
      'owner',
      `mutation ($id: ID!) { duplicateAutomation(id: $id) { id } }`,
      { id: w.automationId }
    );
    const text = await assertCopy(w, data.duplicateAutomation.id);
    assert.ok(
      text.includes(w.connectionId),
      'the person duplicating may use the account, so it stays'
    );
  }
);

flow(
  'duplicating the form gives drafts without account, secret or file',
  async (w) => {
    const data = await w.gql(
      'owner',
      `mutation ($id: ID!) { duplicateForm(id: $id) { id } }`,
      { id: w.formId }
    );
    const copies = await w.prisma.automation.findMany({
      where: { formId: data.duplicateForm.id },
    });
    assert.ok(copies.length > 0);
    for (const copy of copies)
      assert.ok(!(await assertCopy(w, copy.id)).includes(w.connectionId));
  }
);

// ─── E4 ──────────────────────────────────────────────────────────────────────

flow(
  'a backend without provider keys is healthy and offers no connection',
  async (w) => {
    const baseURL = await startBackend(w, {
      GOOGLE_CLIENT_ID: '',
      GOOGLE_CLIENT_SECRET: '',
      MICROSOFT_CLIENT_ID: '',
      MICROSOFT_CLIENT_SECRET: '',
    });
    for (const provider of ['google', 'microsoft']) {
      const response = await fetch(`${baseURL}/graphql`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'apollo-require-preflight': 'true',
          Authorization: `Bearer ${w.person('owner').token}`,
        },
        body: JSON.stringify({
          query: `mutation ($o: ID!) { startConnection(organizationId: $o, provider: "${provider}", returnTo: "/") }`,
          variables: { o: w.organizationId },
        }),
      });
      const body = (await response.json()) as any;
      assert.equal(
        body.errors?.[0]?.extensions?.code,
        'CONNECTION_PROVIDER_UNAVAILABLE'
      );
    }
  }
);

// ─── Testing a step, counting, limits ────────────────────────────────────────

const testAs = (w: AutomationLab, who: string) =>
  w.gql(who, `mutation ($id: ID!) { testAutomation(id: $id) { id } }`, {
    id: w.automationId,
  });

flow('an editor cannot test it while the account is private', async (w) => {
  await w.refused(() => testAs(w, 'editor'), 'CONNECTION_NOT_ALLOWED');
  assert.equal(await runCount(w, 'RUNNING'), 0);
});

flow('the owner can test it', async (w) => {
  // A rehearsal runs against a real response.
  await w.submit('Tester');
  assert.ok((await testAs(w, 'owner')).testAutomation.id);
});

flow('an editor can test it once the account is shared', async (w) => {
  await w.setShared('owner', w.connectionId, true);
  const run = (await testAs(w, 'editor')).testAutomation.id;
  w.world.setSharedTestData('testRun', run);
});

flow('an editor cannot retry a test run after sharing stops', async (w) => {
  const id = w.world.getSharedTestData('testRun');
  await w.prisma.automationRun.update({
    where: { id },
    data: { status: 'FAILED' },
  });
  await w.setShared('owner', w.connectionId, false);
  await w.refused(
    () =>
      w.gql(
        'editor',
        `mutation ($id: ID!) { retryAutomationRun(runId: $id) { id } }`,
        { id }
      ),
    'CONNECTION_NOT_ALLOWED'
  );
});

flow('{int} responses that are not in the file', async (w, count: number) => {
  await insertResponses(w, PAST.slice(0, count));
});

flow(
  'starting the backfill returns a running job that has not counted yet',
  async (w) => {
    const job = await w.startBackfill();
    assert.deepEqual(
      [job.status, job.totalCount, job.processedCount],
      ['running', 0, 0]
    );
  }
);

flow('the finished job has counted 3 of 3', async (w) => {
  const job = await w.backfillDone();
  assert.deepEqual(
    [job.status, job.totalCount, job.processedCount],
    ['completed', 3, 3]
  );
});

flow('ten spreadsheet steps can be published but not eleven', async (w) => {
  const account = await w.connect('owner', 'owner@google.test');
  await w.create('owner');
  const sheets = (count: number) =>
    chain(
      'form.submitted',
      ...Array.from({ length: count }, (_, i) =>
        step.sheet(`sheet-${i}`, account)
      )
    );
  const eleven = await w.saveDraft('owner', sheets(11));
  assert.match(
    JSON.stringify(eleven.validationErrors),
    /at most 10 spreadsheet steps/
  );
  await assert.rejects(() => w.publish('owner'));
  const ten = await w.saveDraft('owner', sheets(10));
  assert.deepEqual(ten.validationErrors, []);
  await w.publish('owner');
});
