/**
 * One organization with people, a published form and the helpers the automation scenarios share.
 * Everything goes through the real API; Prisma is used to set up and to look, and the fake
 * providers (test/fake-providers) play Google and Microsoft.
 */
import axios from 'axios';
import { randomBytes } from 'crypto';
import type { CustomWorld } from '../support/world';
import { fakeProvidersUrl } from '../support/hooks';

export const newId = (): string => randomBytes(12).toString('hex');
export const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export type Provider = 'google' | 'microsoft';

export interface Person {
  id: string;
  email: string;
  token: string;
  organizationId: string;
}

export interface FakeFile {
  id: string;
  owner: string;
  name: string;
  rows: string[][];
  deleted: boolean;
}

export async function until<T>(
  describe: string,
  probe: () => Promise<T | null | undefined | false>,
  timeoutMs = 30_000
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await probe();
    if (value) return value;
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${describe}`);
    await sleep(250);
  }
}

// ─── Fake providers ──────────────────────────────────────────────────────────

export const fake = {
  control: async (command: string, input: Record<string, unknown> = {}) =>
    (await axios.post(`${fakeProvidersUrl()}/__control/${command}`, input)).data,
  state: async (): Promise<{ files: FakeFile[]; requests: string[] }> => fake.control('state'),
  /** Files that still exist, oldest first. */
  files: async (owner?: string): Promise<FakeFile[]> =>
    (await fake.state()).files.filter((file) => !file.deleted && (!owner || file.owner === owner)),
};

// ─── Graphs ──────────────────────────────────────────────────────────────────

export const step = {
  sheet: (id: string, connectionId: string | undefined, config: Record<string, unknown> = {}) => ({
    id,
    type: 'action',
    data: { actionType: 'google-sheets', config: { connectionId, spreadsheetName: 'Leads', ...config } },
  }),
  excel: (id: string, connectionId: string, config: Record<string, unknown> = {}) => ({
    id,
    type: 'action',
    data: { actionType: 'microsoft-sheets', config: { connectionId, workbookName: 'Leads', ...config } },
  }),
  webhook: (id: string, url: string) => ({ id, type: 'action', data: { actionType: 'webhook', config: { url } } }),
  email: (id: string, recipientEmail: string) => ({
    id,
    type: 'action',
    data: {
      actionType: 'email',
      config: { recipientEmail, subject: 'New response', message: '<p>A response arrived</p>' },
    },
  }),
  condition: (id: string, fieldId: string, value: string) => ({
    id,
    type: 'condition',
    data: { combinator: 'AND', rules: [{ fieldId, operator: 'EQUALS', value }] },
  }),
  delay: (id: string, amount = 1, unit = 'minutes') => ({ id, type: 'delay', data: { amount, unit } }),
  digest: (id: string) => ({ id, type: 'digest', data: { includeExistingResponses: true } }),
};

type Node = { id: string; type: string; data?: unknown };

/** trigger -> nodes... -> end. A condition continues on its "true" branch and ends on "false". */
export const chain = (triggerType: string, ...nodes: Node[]) => {
  const all: Node[] = [{ id: 'trigger', type: 'trigger', data: { triggerType } }, ...nodes, { id: 'end', type: 'end' }];
  const edges = all.slice(0, -1).flatMap((node, index) => {
    const next = { id: `e-${node.id}`, source: node.id, target: all[index + 1].id };
    return node.type === 'condition'
      ? [{ ...next, sourceHandle: 'true' }, { id: `e-${node.id}-no`, source: node.id, target: 'end', sourceHandle: 'false' }]
      : [next];
  });
  return { nodes: all, edges };
};

const AUTOMATION = `id formId status triggerType graph draftGraph draftRevision hasUnpublishedChanges version`;

export class AutomationLab {
  people = new Map<string, Person>();
  formId = '';
  automationId = '';
  connectionId = '';
  /** Every GraphQL response and redirect the tests received, for the "no token anywhere" check. */
  seen: string[] = [];
  lastError = '';
  lastErrorExtensions: any;

  constructor(readonly world: CustomWorld) {}

  get prisma() {
    return this.world.prisma;
  }

  get organizationId() {
    return this.person('owner').organizationId;
  }

  person(name: string): Person {
    const person = this.people.get(name);
    if (!person) throw new Error(`No person "${name}" in this scenario`);
    return person;
  }

  async gql<T = any>(who: string | null, query: string, variables: Record<string, unknown> = {}): Promise<T> {
    const response = await this.world.authUtils.graphqlRequest(query, variables, who ? this.person(who).token : '');
    this.seen.push(JSON.stringify(response.data));
    const [error] = response.data.errors ?? [];
    if (error) {
      this.lastErrorExtensions = error.extensions;
      throw new Error(`${error.message} [${error.extensions?.code}]`);
    }
    return response.data.data as T;
  }

  /** Runs `work` expecting it to fail; the message is kept in `lastError`. */
  async refused(work: () => Promise<unknown>, code: string): Promise<void> {
    try {
      await work();
    } catch (error: any) {
      this.lastError = error.message;
      if (!error.message.includes(`[${code}]`)) throw new Error(`Expected ${code}, got: ${error.message}`);
      return;
    }
    throw new Error(`Expected ${code}, but the request was accepted`);
  }

  // ─── People and forms ──────────────────────────────────────────────────────

  private async signUp(name: string): Promise<{ id: string; email: string; token: string }> {
    const email = `${name}-${newId()}@flow.test`;
    const response = await this.world.authUtils.axiosInstance.post('/api/auth/sign-up/email', {
      email,
      password: `Pw!${newId()}`,
      name,
      callbackURL: '/',
    });
    return { id: response.data.user.id, email, token: response.headers['set-auth-token'] ?? response.data.token };
  }

  async createOwner(name: string): Promise<Person> {
    const user = await this.signUp(name);
    const organization = await this.world.authUtils.axiosInstance.post(
      '/api/auth/organization/create',
      { name: `Org ${name}`, slug: `org-${newId()}` },
      { headers: { Authorization: `Bearer ${user.token}` } }
    );
    const person = { ...user, organizationId: organization.data.id };
    this.people.set(name, person);
    return person;
  }

  async addMember(name: string): Promise<Person> {
    const user = await this.signUp(name);
    await this.prisma.member.create({
      data: { id: newId(), organizationId: this.organizationId, userId: user.id, role: 'member', createdAt: new Date() },
    });
    const person = { ...user, organizationId: this.organizationId };
    this.people.set(name, person);
    return person;
  }

  async share(name: string, permission: 'VIEWER' | 'EDITOR' | 'OWNER', formId = this.formId): Promise<void> {
    await this.prisma.formPermission.create({
      data: { id: newId(), formId, userId: this.person(name).id, permission, grantedById: this.person('owner').id },
    });
  }

  async createForm(title = 'Flow form'): Promise<string> {
    const field = (id: string, label: string) => ({
      id,
      type: 'text_input_field',
      label,
      defaultValue: '',
      prefix: '',
      hint: '',
      placeholder: '',
      validation: { type: 'text_input_field', required: false },
    });
    const form = await this.prisma.form.create({
      data: {
        id: newId(),
        title,
        shortUrl: newId().slice(0, 10),
        formSchema: {
          pages: [{ id: 'page-1', title: 'Page', order: 0, fields: [field('name', 'Name'), field('attend', 'Attendance')] }],
          layout: { theme: 'light', textColor: '#000000', spacing: 'normal', code: 'L1', customBackGroundColor: '#ffffff', backgroundImageKey: '' },
          isShuffleEnabled: false,
        },
        isPublished: true,
        organizationId: this.organizationId,
        createdById: this.person('owner').id,
      },
    });
    return form.id;
  }

  // ─── Accounts ──────────────────────────────────────────────────────────────

  private redirectGet(url: string, headers: Record<string, string>) {
    return this.world.authUtils.axiosInstance.get(url, {
      headers,
      maxRedirects: 0,
      validateStatus: (status) => status < 400,
    });
  }

  /** The signed start URL, as the app gets it before sending the browser there. */
  async startUrl(who: string, provider: Provider, organizationId = this.organizationId): Promise<string> {
    const data = await this.gql(
      who,
      `mutation ($organizationId: ID!, $provider: String!) {
        startConnection(organizationId: $organizationId, provider: $provider, returnTo: "/dashboard")
      }`,
      { organizationId, provider }
    );
    return data.startConnection;
  }

  /** First leg in "the browser" of `who`: either on to consent (state + cookie) or refused. */
  async openStart(who: string | null, url: string): Promise<{ location: string; cookie: string }> {
    const response = await this.redirectGet(url, who ? { Authorization: `Bearer ${this.person(who).token}` } : {});
    const location: string = response.headers.location;
    this.seen.push(location);
    return { location, cookie: (response.headers['set-cookie'] ?? []).map((c: string) => c.split(';')[0]).join('; ') };
  }

  /** The provider sends the browser back; returns the fragment the app receives. */
  async openCallback(
    who: string | null,
    provider: Provider,
    consent: { location: string; cookie: string },
    outcome: Record<string, string>
  ): Promise<URLSearchParams> {
    const state = new URL(consent.location).searchParams.get('state') ?? '';
    const query = new URLSearchParams({ state, ...outcome });
    const response = await this.redirectGet(`/api/integrations/${provider}/callback?${query}`, {
      Cookie: consent.cookie,
      ...(who ? { Authorization: `Bearer ${this.person(who).token}` } : {}),
    });
    this.seen.push(response.headers.location);
    return new URLSearchParams(response.headers.location.split('#')[1]);
  }

  /** The whole flow; `account` is the address "Google" says consented. */
  async connect(
    who: string,
    account: string,
    provider: Provider = 'google',
    organizationId = this.organizationId
  ): Promise<string> {
    const consent = await this.openStart(who, await this.startUrl(who, provider, organizationId));
    const result = await this.openCallback(who, provider, consent, { code: `account:${account}` });
    const id = result.get('connection');
    if (!id) throw new Error(`Connecting failed: ${result}`);
    this.connectionId = id;
    return id;
  }

  async connections(who: string): Promise<any[]> {
    const data = await this.gql(
      who,
      `query ($organizationId: ID!) {
        connections(organizationId: $organizationId) {
          id provider accountEmail shared status isMine canManage canShare needsReplacing connectedBy { id name }
        }
      }`,
      { organizationId: this.organizationId }
    );
    return data.connections;
  }

  setShared(who: string, id: string, shared: boolean) {
    return this.gql(who, `mutation ($id: ID!, $shared: Boolean!) { setConnectionShared(id: $id, shared: $shared) { id shared } }`, {
      id,
      shared,
    });
  }

  deleteConnection(who: string, id: string) {
    return this.gql(who, `mutation ($id: ID!) { deleteConnection(id: $id) }`, { id });
  }

  // ─── Automations ───────────────────────────────────────────────────────────

  async create(who: string, triggerType = 'form.submitted', formId = this.formId, name = 'Flow'): Promise<string> {
    const data = await this.gql(
      who,
      `mutation ($formId: ID!, $name: String!, $triggerType: String!) {
        createAutomation(formId: $formId, name: $name, triggerType: $triggerType) { id }
      }`,
      { formId, name, triggerType }
    );
    this.automationId = data.createAutomation.id;
    return this.automationId;
  }

  async read(who: string, id = this.automationId): Promise<any> {
    return (await this.gql(who, `query ($id: ID!) { automation(id: $id) { ${AUTOMATION} } }`, { id })).automation;
  }

  async saveDraft(who: string, graph: unknown, options: { id?: string; baseRevision?: number; triggerConfig?: unknown } = {}) {
    const id = options.id ?? this.automationId;
    const baseRevision = options.baseRevision ?? (await this.read(who, id)).draftRevision;
    const data = await this.gql(
      who,
      `mutation ($id: ID!, $graph: JSON, $baseRevision: Int!, $triggerConfig: JSON) {
        saveAutomationDraft(id: $id, graph: $graph, baseRevision: $baseRevision, triggerConfig: $triggerConfig) {
          automation { ${AUTOMATION} } validationErrors { nodeId code message }
        }
      }`,
      { id, graph, baseRevision, triggerConfig: options.triggerConfig }
    );
    return data.saveAutomationDraft;
  }

  async publish(who: string, id = this.automationId, activate = true): Promise<any> {
    const { draftRevision } = await this.read(who, id);
    const data = await this.gql(
      who,
      `mutation ($id: ID!, $baseRevision: Int!, $activate: Boolean) {
        publishAutomation(id: $id, baseRevision: $baseRevision, activate: $activate) { ${AUTOMATION} }
      }`,
      { id, baseRevision: draftRevision, activate }
    );
    return data.publishAutomation;
  }

  /** Draft + publish + switch on, in one go. */
  async live(who: string, graph: unknown, options: { triggerType?: string; triggerConfig?: unknown; name?: string } = {}) {
    const id = await this.create(who, options.triggerType ?? 'form.submitted', this.formId, options.name ?? 'Flow');
    await this.saveDraft(who, graph, { triggerConfig: options.triggerConfig });
    await this.publish(who, id);
    return id;
  }

  setStatus(who: string, status: string, id = this.automationId) {
    return this.gql(who, `mutation ($id: ID!, $status: String!) { setAutomationStatus(id: $id, status: $status) { status } }`, {
      id,
      status,
    });
  }

  // ─── Responses and runs ────────────────────────────────────────────────────

  async submit(name: string, attend = 'In person', formId = this.formId): Promise<string> {
    const data = await this.gql(
      null,
      `mutation ($input: SubmitResponseInput!) { submitResponse(input: $input) { id } }`,
      { input: { formId, data: { name, attend } } }
    );
    return data.submitResponse.id;
  }

  async runFor(responseId: string | null, automationId = this.automationId, statuses = ['COMPLETED', 'PARTIAL', 'FAILED']) {
    return until(`a ${statuses.join('/')} run`, async () =>
      this.prisma.automationRun.findFirst({
        where: { automationId, responseId, status: { in: statuses } },
        include: { stepRuns: true },
        orderBy: { startedAt: 'desc' },
      })
    );
  }

  async submitAndWait(name: string, attend?: string) {
    const responseId = await this.submit(name, attend);
    return { responseId, run: await this.runFor(responseId) };
  }

  async stepStates(who = 'owner', automationId = this.automationId): Promise<any[]> {
    const data = await this.gql(
      who,
      `query ($automationId: ID!) { automationStepStates(automationId: $automationId) { nodeId fileUrl fileName pendingResponses } }`,
      { automationId }
    );
    return data.automationStepStates;
  }

  async startBackfill(who = 'owner', nodeId = 'sheet', automationId = this.automationId): Promise<any> {
    const data = await this.gql(
      who,
      `mutation ($automationId: ID!, $nodeId: ID!) {
        startAutomationBackfill(automationId: $automationId, nodeId: $nodeId) { id status totalCount processedCount }
      }`,
      { automationId, nodeId }
    );
    return data.startAutomationBackfill;
  }

  async backfillJob(nodeId = 'sheet', automationId = this.automationId): Promise<any> {
    const data = await this.gql(
      'owner',
      `query ($automationId: ID!, $nodeId: ID!) {
        automationBackfillJob(automationId: $automationId, nodeId: $nodeId) {
          id status totalCount processedCount succeededCount failedCount errorMessage
        }
      }`,
      { automationId, nodeId }
    );
    return data.automationBackfillJob;
  }

  async backfillDone(nodeId = 'sheet') {
    return until(
      'the backfill to stop',
      async () => {
        const job = await this.backfillJob(nodeId);
        return job && job.status !== 'running' ? job : null;
      },
      60_000
    );
  }

  /** The "Name" column of a file's data rows. */
  static names(file: FakeFile): string[] {
    const column = file.rows[0].indexOf('Name');
    return file.rows.slice(1).map((row) => row[column]);
  }
}

export const lab = (world: CustomWorld): AutomationLab => world.getSharedTestData('lab');
