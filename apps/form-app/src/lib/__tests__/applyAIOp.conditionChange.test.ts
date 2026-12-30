// The barrel's circular validation import leaves these undefined under jest's CJS runner.
jest.mock('@dculus/types', () => ({
  ...jest.requireActual('@dculus/types'),
  sanitizeDesignTokens: jest.requireActual('@dculus/types/validation').sanitizeDesignTokens,
  sanitizeCardOptions: jest.requireActual('@dculus/types/validation').sanitizeCardOptions,
}));
jest.mock('../config', () => ({
  getApiBaseUrl: () => 'http://localhost:4000',
  isCardFormsEnabled: () => true,
  isGridLayoutEnabled: () => true,
}));
(global as any).fetch = jest.fn(() => Promise.resolve({ ok: true }));

import { applyAIOp } from '../applyAIOp';

const rule = {
  id: 'r1',
  enabled: true,
  combinator: 'all',
  terms: [{ fieldId: 'f-2', operator: 'equals', value: 'India' }],
  actions: [{ type: 'showField', fieldIds: ['f-1'] }],
};

const makeStore = (conditions: unknown[] = []) => ({
  pages: [],
  conditions,
  addCondition: jest.fn(() => true),
  syncFromYDoc: jest.fn(),
  updateCondition: jest.fn(() => true),
});

describe('applyAIOp — logic rules', () => {
  it('adds a new rule', () => {
    const store = makeStore();
    applyAIOp({ type: 'ADD_CONDITION_RULE', rule, summary: 'If…' }, store as any, 'form-1');
    expect(store.addCondition).toHaveBeenCalledWith(rule);
  });

  it('replaces a rule that is already there instead of adding a second one', () => {
    const store = makeStore([rule]);
    applyAIOp({ type: 'ADD_CONDITION_RULE', rule }, store as any);
    expect(store.addCondition).not.toHaveBeenCalled();
    expect(store.updateCondition).toHaveBeenCalledWith('r1', rule);
  });

  it('turns an existing rule off', () => {
    const store = makeStore([rule]);
    applyAIOp({ type: 'CHANGE_CONDITION_RULE', ruleId: 'r1', rule: { ...rule, enabled: false } }, store as any);
    expect(store.updateCondition).toHaveBeenCalledWith('r1', { ...rule, enabled: false });
  });

  it('drops malformed rules, and changes to another rule or to one that is gone', () => {
    const store = makeStore([rule]);
    applyAIOp({ type: 'ADD_CONDITION_RULE', rule: { ...rule, combinator: 'bad' } }, store as any);
    applyAIOp({ type: 'CHANGE_CONDITION_RULE', ruleId: 'r1', rule: { ...rule, id: 'other' } }, store as any);
    applyAIOp({ type: 'CHANGE_CONDITION_RULE', ruleId: 'gone', rule: { ...rule, id: 'gone' } }, store as any);
    expect(store.addCondition).not.toHaveBeenCalled();
    expect(store.updateCondition).not.toHaveBeenCalled();
  });

  it('reports a rule that could not be written', () => {
    const store = { ...makeStore(), addCondition: jest.fn(() => false) };
    expect(applyAIOp({ type: 'ADD_CONDITION_RULE', rule }, store as any)).toBe('NOT_CONNECTED');
  });
});
