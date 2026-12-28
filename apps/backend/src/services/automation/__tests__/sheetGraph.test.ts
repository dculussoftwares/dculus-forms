import { describe, expect, it } from 'vitest';
import { findConnectionErrors, type ConnectionFacts } from '../graphValidator.js';
import { MAX_SHEET_STEPS, describeGraphSizeViolation } from '../limits.js';
import { listSheetNodes, stepDestination, stripSheetBindings, toHandlerConfig } from '../sheetGraph.js';

const step = (config: unknown, id = 's', actionType = 'google-sheets') => ({ id, type: 'action', data: { actionType, config } });
const graph = (...nodes: unknown[]) => ({ nodes, edges: [] });

describe('stripSheetBindings', () => {
  it('keeps what a user sets and drops tokens and file ids', () => {
    const user = { connectionId: 'c1', spreadsheetName: 'Leads', destinationFolder: { id: 'f' } };
    const result = stripSheetBindings(
      graph(step({ ...user, googleToken: { accessToken: 'x' }, spreadsheetId: 's1', spreadsheetUrl: 'u', sheetColumns: [] }))
    );
    expect(result).toEqual(graph(step(user)));
  });

  it('returns the same object when there is nothing to drop, and leaves other steps alone', () => {
    const clean = graph(step({ connectionId: 'c1' }), step({ secret: 'x', accessToken: 'y' }, 'w', 'webhook'));
    expect(stripSheetBindings(clean)).toBe(clean);
    expect(stripSheetBindings(null)).toBeNull();
  });
});

describe('findConnectionErrors', () => {
  const facts: ConnectionFacts = new Map([
    ['mine', { provider: 'google', usable: true }],
    ['private', { provider: 'google', usable: false }],
    ['microsoft', { provider: 'microsoft', usable: true }],
  ]);
  const codes = (next: unknown, ...carriedFrom: unknown[]) =>
    findConnectionErrors(next, facts, carriedFrom).map((error) => error.code);

  it('accepts an account the user may use', () => {
    expect(codes(graph(step({ connectionId: 'mine' })))).toEqual([]);
  });

  it.each([undefined, null, '', { id: 'mine' }])('asks for an account when it is %j', (connectionId) => {
    expect(codes(graph(step({ connectionId })))).toEqual(['CONNECTION_REQUIRED']);
  });

  it.each(['private', 'unknown-or-other-organization', 'microsoft', ' mine '])('refuses to pick %j', (connectionId) => {
    expect(codes(graph(step({ connectionId })))).toEqual(['CONNECTION_NOT_ALLOWED']);
  });

  it("lets a step keep a colleague's account", () => {
    const live = graph(step({ connectionId: 'private', spreadsheetName: 'Leads' }));
    expect(codes(live, live)).toEqual([]);
  });

  it.each([
    ['folder', { destinationFolder: { id: 'my-folder' } }],
    ['file name', { spreadsheetName: 'Other' }],
  ])("does not let anyone else change that step's %s", (_label, change) => {
    const live = graph(step({ connectionId: 'private', spreadsheetName: 'Leads' }));
    const next = graph(step({ connectionId: 'private', spreadsheetName: 'Leads', ...change }));
    expect(codes(next, live)).toEqual(['CONNECTION_NOT_ALLOWED']);
  });

  it("does not let a colleague's account move to another step", () => {
    const live = graph(step({ connectionId: 'private' }));
    expect(codes(graph(step({ connectionId: 'private' }, 'other')), live)).toEqual(['CONNECTION_NOT_ALLOWED']);
    // Nor to a second node claiming the same id.
    const twin = step({ connectionId: 'private', destinationFolder: { id: 'x' } });
    expect(codes(graph(step({ connectionId: 'private' }), twin), live)).toEqual(['CONNECTION_NOT_ALLOWED']);
  });

  it('asks for a new account when the kept one no longer exists', () => {
    const live = graph(step({ connectionId: 'deleted' }));
    expect(codes(live, live)).toEqual(['CONNECTION_REQUIRED']);
  });
});

describe('reading a spreadsheet step', () => {
  const read = (config: unknown, actionType = 'microsoft-sheets') => listSheetNodes(graph(step(config, 's', actionType)))[0];
  const base = { connectionId: 'c1', destinationFolder: { id: 'f1', name: 'F' }, workbookName: 'Leads', worksheetName: 'Data' };

  // Whatever a handler would act on differently has to be a different destination for the account check.
  it.each([
    ['folder id as a list', { destinationFolder: { id: ['x'], name: 'F' } }],
    ['folder id with spaces', { destinationFolder: { id: ' f1 ', name: 'F' } }],
    ['folder as text', { destinationFolder: 'x' }],
    ['worksheet as a list', { worksheetName: ['x'] }],
    ['worksheet with spaces', { worksheetName: ' Data ' }],
    ['name as a list', { workbookName: ['x'] }],
    ['name with spaces', { workbookName: ' Leads ' }],
    ['account with spaces', { connectionId: ' c1 ' }],
    ['account as a list', { connectionId: ['c1'] }],
  ])('gives the handler the values that were checked: %s', (_label, change) => {
    const places = [base, { ...base, destinationFolder: null }, { ...base, ...change }].map((config) => {
      const node = read(config);
      const { destinationFolder, ...rest } = toHandlerConfig(node) as any;
      return { checked: stepDestination(node), used: JSON.stringify([node.connectionId, destinationFolder?.id ?? null, rest]) };
    });
    for (const a of places) for (const b of places) expect(a.checked === b.checked).toBe(a.used === b.used);
    const { destinationFolder, workbookName, worksheetName } = toHandlerConfig(read({ ...base, ...change })) as any;
    for (const value of [destinationFolder?.id, workbookName, worksheetName]) expect(['string', 'undefined']).toContain(typeof value);
  });
});

it('limits the number of spreadsheet steps', () => {
  const steps = (count: number) => graph(...Array.from({ length: count }, (_, i) => step({}, `s${i}`)));
  expect(describeGraphSizeViolation(steps(MAX_SHEET_STEPS))).toBeNull();
  expect(describeGraphSizeViolation(steps(MAX_SHEET_STEPS + 1))).toMatch(/spreadsheet steps/);
});
