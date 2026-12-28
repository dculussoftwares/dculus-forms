import { describe, expect, it } from 'vitest';
import { findConnectionErrors, type ConnectionFacts } from '../graphValidator.js';
import { stripSheetBindings } from '../sheetGraph.js';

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

  it.each([undefined, null, ''])('asks for an account when it is %j', (connectionId) => {
    expect(codes(graph(step({ connectionId })))).toEqual(['CONNECTION_REQUIRED']);
  });

  it.each(['private', 'unknown-or-other-organization', 'microsoft', { id: 'mine' }])('refuses to pick %j', (connectionId) => {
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
