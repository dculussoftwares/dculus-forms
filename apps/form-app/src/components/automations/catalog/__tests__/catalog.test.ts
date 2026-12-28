import type { StepContext, Translate } from '../types';

const mockIsIntegrationAvailable = jest.fn((_type: string) => true);
jest.mock('@apollo/client', () => ({ gql: () => ({}) }));
jest.mock('@apollo/client/react', () => ({ useLazyQuery: jest.fn(), useQuery: jest.fn(), useMutation: jest.fn() }));
jest.mock('../../../../lib/edition', () => ({
  isIntegrationAvailable: (type: string) => mockIsIntegrationAvailable(type),
}));

import en from '../../../../locales/en/automations.json';
import filterRow from '../../../../locales/en/filterRow.json';
import {
  definitionForNode,
  graphDeliversOffPlatform,
  groupSteps,
  nodeTitle,
  searchSteps,
  STEP_DEFINITIONS,
  stepsForEdge,
} from '../index';
import { describeAutomation } from '../sentence';
import { getAutomationStarts, uniqueName } from '../../automationStarts';

const translator =
  (dictionary: object): Translate =>
  (key, options) => {
    const found = key.split('.').reduce<any>((node, part) => node?.[part], dictionary);
    if (typeof found !== 'string') return options?.defaultValue ?? `MISSING:${key}`;
    return found.replace(/{{(\w+)}}/g, (_, name) => String(options?.values?.[name] ?? ''));
  };
const t = translator(en);

const makeContext = (overrides: Partial<StepContext> = {}): StepContext => ({
  t,
  tFilter: translator(filterRow),
  triggerConfig: null,
  formTitle: 'Registration',
  fields: [
    { id: 'attendance', type: 'text_input_field', label: 'Attendance' },
    { id: 'mail', type: 'email_field', label: 'Your email' },
    { id: '__digestCount', type: 'number_field', label: 'New responses count' },
  ] as unknown as StepContext['fields'],
  labelSource: null,
  hasDigest: false,
  ...overrides,
});

const trigger = { id: 'trigger', type: 'trigger', data: {} };
const end = { id: 'end', type: 'end' };
const action = (id: string, actionType: string, config: object = {}) => ({
  id,
  type: 'action',
  data: { actionType, config },
});
const attendanceRule = { fieldId: 'attendance', operator: 'EQUALS', value: 'In person' };

const chain = (...middle: { id: string; type: string; data?: any }[]) => {
  const nodes = [trigger, ...middle, end];
  const edges = nodes.slice(0, -1).map((node, i) => ({
    id: `e${i}`,
    source: node.id,
    target: nodes[i + 1].id,
    ...(node.type === 'condition' ? { sourceHandle: 'true' } : {}),
  }));
  middle
    .filter((n) => n.type === 'condition')
    .forEach((n) => edges.push({ id: `${n.id}-no`, source: n.id, target: 'end', sourceHandle: 'false' }));
  return { nodes, edges };
};

beforeEach(() => mockIsIntegrationAvailable.mockReturnValue(true));

describe('step catalog', () => {
  it('has unique ids and translated copy for every block', () => {
    expect(new Set(STEP_DEFINITIONS.map((d) => d.id)).size).toBe(STEP_DEFINITIONS.length);
    for (const d of STEP_DEFINITIONS) {
      const copy = [
        t(`steps.${d.i18nKey}.name`),
        t(`steps.${d.i18nKey}.description`),
        d.summary(d.defaultData(), makeContext()),
        d.sentence(d.defaultData(), makeContext()) ?? '',
      ].join(' ');
      expect(copy).not.toContain('MISSING:');
      if (d.kind !== 'start') expect(d.group).toBeDefined();
    }
  });

  it('offers no block without a handler', () => {
    expect(STEP_DEFINITIONS.filter((d) => d.kind === 'action').map((d) => d.id)).toEqual([
      'email',
      'google-sheets',
      'microsoft-sheets',
      'webhook',
    ]);
  });

  it('names a condition by its shape, and a step by its own name first', () => {
    const condition = { id: 'c', type: 'condition', data: {} };
    expect(definitionForNode(condition, 'form.submitted').id).toBe('only-if');
    expect(definitionForNode(condition, 'form.submitted', true).id).toBe('split');

    const named = { id: 'a', type: 'action', data: { actionType: 'webhook', name: 'Tell the CRM' } };
    expect(nodeTitle(named, definitionForNode(named, 'form.submitted'), t)).toBe('Tell the CRM');
  });

  it('keeps an action it does not know visible but never ready', () => {
    const node = action('a', 'slack');
    const definition = definitionForNode(node, 'form.submitted');
    expect(definition.id).toBe('unknown');
    expect(definition.needsSetup({}, { triggerConfig: null })).toBe(true);
    expect(nodeTitle(node, definition, t)).toBe('slack');
  });

  it.each([
    ['email', {}, true],
    ['email', { recipientEmail: 'a@b.co', subject: 'Hi', message: '<p>x</p>' }, false],
    ['email', { recipientFieldId: 'mail', subject: 'Hi', message: '<p>x</p>' }, false],
    ['webhook', { url: 'http://example.com' }, true],
    ['webhook', { url: 'https://example.com' }, false],
    ['google-sheets', {}, true],
    ['google-sheets', { connectionId: 'c1' }, false],
    ['microsoft-sheets', { microsoftToken: 'x' }, true],
    ['microsoft-sheets', { connectionId: 'c1' }, false],
  ])('%s with %j needs setup: %s', (type, config, expected) => {
    const node = action('a', type, config);
    expect(definitionForNode(node, 'form.submitted').needsSetup(node.data, { triggerConfig: null })).toBe(expected);
  });

  it('flags conditions without complete rules and schedules without a schedule', () => {
    const onlyIf = definitionForNode({ id: 'c', type: 'condition' }, 'form.submitted');
    expect(onlyIf.needsSetup({ rules: [] }, { triggerConfig: null })).toBe(true);
    expect(onlyIf.needsSetup({ rules: [attendanceRule] }, { triggerConfig: null })).toBe(false);

    const schedule = definitionForNode(trigger, 'schedule');
    expect(schedule.needsSetup({}, { triggerConfig: null })).toBe(true);
    expect(schedule.needsSetup({}, { triggerConfig: { cron: '0 9 * * 1' } })).toBe(false);
  });
});

describe('stepsForEdge', () => {
  const ids = (graph: ReturnType<typeof chain>, edgeIndex: number, triggerType: string) =>
    stepsForEdge(graph.edges[edgeIndex], graph.nodes, triggerType).map((d) => d.id);

  it('offers collecting responses only straight after a schedule, and only once', () => {
    const plain = chain(action('a', 'email'));
    expect(ids(plain, 0, 'schedule')).toContain('digest');
    expect(ids(plain, 1, 'schedule')).not.toContain('digest');
    expect(ids(plain, 0, 'form.submitted')).not.toContain('digest');
    expect(ids(chain({ id: 'd', type: 'digest' }), 0, 'schedule')).not.toContain('digest');
  });

  it('offers both condition blocks and never a start', () => {
    const offered = ids(chain(), 0, 'form.submitted');
    expect(offered).toEqual(expect.arrayContaining(['only-if', 'split']));
    expect(offered).not.toContain('form.submitted');
  });

  it('hides apps this instance has no credentials for', () => {
    mockIsIntegrationAvailable.mockImplementation((type) => type !== 'google-sheets');
    expect(ids(chain(), 0, 'form.submitted')).not.toContain('google-sheets');
  });

  it('groups in a fixed order and searches names, descriptions and groups', () => {
    const offered = stepsForEdge(chain().edges[0], chain().nodes, 'form.submitted');
    expect(groupSteps(offered).map((g) => g.group)).toEqual(['message', 'save', 'connect', 'flow']);
    expect(searchSteps(offered, 'google', t).map((d) => d.id)).toEqual(['google-sheets']);
    expect(searchSteps(offered, 'add ROW', t).map((d) => d.id)).toEqual(['google-sheets', 'microsoft-sheets']);
    expect(searchSteps(offered, 'zzz', t)).toEqual([]);
  });
});

describe('describeAutomation', () => {
  it('reads as one plain sentence', () => {
    const graph = chain(
      { id: 'c', type: 'condition', data: { rules: [attendanceRule], combinator: 'AND' } },
      action('a', 'google-sheets')
    );
    expect(describeAutomation(graph, 'form.submitted', makeContext())).toBe(
      'When someone submits, if Attendance equals In person, add a row to Google Sheets'
    );
  });

  it('joins several steps with "then" and names who gets an email', () => {
    const graph = chain(
      action('a', 'email', { recipientFieldId: 'mail' }),
      { id: 'w', type: 'delay', data: { amount: 3, unit: 'days' } },
      action('b', 'email', { recipientEmail: 'team@example.com, two@example.com' })
    );
    expect(describeAutomation(graph, 'form.submitted', makeContext())).toBe(
      'When someone submits, email the address in Your email, then wait 3 days, then email team@example.com (+1)'
    );
  });

  it('describes a scheduled summary', () => {
    const graph = chain(
      { id: 'd', type: 'digest', data: {} },
      {
        id: 'c',
        type: 'condition',
        data: { rules: [{ fieldId: '__digestCount', operator: 'GREATER_THAN', value: '0' }] },
      },
      action('a', 'email', { includeDigestTable: true })
    );
    const ctx = makeContext({ hasDigest: true, triggerConfig: { cron: '0 9 * * 1' } });
    expect(describeAutomation(graph, 'schedule', ctx)).toMatch(
      /^Every Monday at .+, if there are new responses, email a summary of new responses$/
    );
  });

  it('leaves out a check that has nothing after it', () => {
    const check = { id: 'c', type: 'condition', data: { rules: [attendanceRule] } };
    expect(describeAutomation(chain(action('a', 'webhook'), check), 'form.submitted', makeContext())).toBe(
      'When someone submits, send it to a webhook'
    );
  });

  it('stops at a split and says so when there are no steps', () => {
    const graph = chain({ id: 'c', type: 'condition', data: { rules: [] } }, action('a', 'email'));
    graph.nodes.push(action('b', 'webhook'));
    graph.edges.find((e) => e.id === 'c-no')!.target = 'b';
    graph.edges.push({ id: 'b-end', source: 'b', target: 'end' });
    expect(describeAutomation(graph, 'form.submitted', makeContext())).toBe(
      'When someone submits, follow one of two paths'
    );
    expect(describeAutomation(chain(), 'response.edited', makeContext())).toBe(
      'When a response is edited, nothing happens yet'
    );
    expect(describeAutomation(null, 'form.submitted', makeContext())).toBe('When someone submits, nothing happens yet');
  });
});

describe('graphDeliversOffPlatform', () => {
  it('matches the server rule', () => {
    expect(graphDeliversOffPlatform(chain())).toBe(false);
    for (const type of ['webhook', 'email', 'google-sheets', 'microsoft-sheets']) {
      expect(graphDeliversOffPlatform(chain(action('a', type)))).toBe(true);
    }
    expect(graphDeliversOffPlatform(null)).toBe(false);
  });
});

describe('gallery starts', () => {
  it('groups single-step starts by outcome and offers every trigger empty', () => {
    const { byOutcome, flows, empty } = getAutomationStarts(t);
    expect(byOutcome.map((g) => [g.group, g.items.map((i) => i.template)])).toEqual([
      ['message', ['confirmation-email']],
      ['save', ['google-sheets', 'microsoft-sheets']],
      ['connect', ['notify-webhook']],
    ]);
    expect(flows.map((f) => f.template)).toEqual(['follow-up-email', 'weekly-digest']);
    expect(empty.map((e) => e.triggerType)).toEqual(['form.submitted', 'response.edited', 'schedule']);
    expect(JSON.stringify([byOutcome, flows, empty])).not.toContain('MISSING:');
  });

  it('numbers a default name that is taken', () => {
    expect(uniqueName('Webhook', [])).toBe('Webhook');
    expect(uniqueName('Webhook', ['webhook', 'Webhook 2'])).toBe('Webhook 3');
  });
});
