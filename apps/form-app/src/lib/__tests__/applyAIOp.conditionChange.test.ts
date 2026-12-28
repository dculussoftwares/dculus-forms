// The barrel's circular validation import leaves these undefined under jest's CJS runner.
jest.mock('@dculus/types', () => ({
  ...jest.requireActual('@dculus/types'),
  sanitizeDesignTokens: jest.requireActual('@dculus/types/validation').sanitizeDesignTokens,
  sanitizeCardOptions: jest.requireActual('@dculus/types/validation').sanitizeCardOptions,
}));
jest.mock('../config', () => ({
  getApiBaseUrl: () => 'http://localhost:4000',
  isCardFormsEnabled: () => true,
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

const makeStore = () => ({ pages: [], addPendingConditionChange: jest.fn() });

describe('applyAIOp — PROPOSE_CONDITION_CHANGE (queued, never applied directly)', () => {
  beforeEach(() => ((global as any).fetch as jest.Mock).mockClear());

  it.each(['disable', 'enable', 'delete'])('queues a %s proposal keyed by toolCallId', (action) => {
    const store = makeStore();
    applyAIOp({ type: 'PROPOSE_CONDITION_CHANGE', action, ruleId: 'r1', ruleSummary: 'If…', rationale: 'Why' }, store as any, 'form-1', 'call-1');
    expect(store.addPendingConditionChange).toHaveBeenCalledWith({ id: 'call-1', formId: 'form-1', action, ruleId: 'r1', rationale: 'Why' });
    // A proposal does not change the form, so the AI's schema cache is left alone
    expect((global as any).fetch).not.toHaveBeenCalled();
  });

  it('queues a sanitized replacement that keeps the rule id', () => {
    const store = makeStore();
    applyAIOp({ type: 'PROPOSE_CONDITION_CHANGE', action: 'replace', ruleId: 'r1', rule, rationale: 'Fix' }, store as any, 'form-1', 'call-2');
    expect(store.addPendingConditionChange).toHaveBeenCalledWith({ id: 'call-2', formId: 'form-1', action: 'replace', ruleId: 'r1', rule, rationale: 'Fix' });
  });

  it('drops a replacement that is malformed or retargets another rule', () => {
    const store = makeStore();
    applyAIOp({ type: 'PROPOSE_CONDITION_CHANGE', action: 'replace', ruleId: 'r1', rule: { ...rule, combinator: 'bad' } }, store as any);
    applyAIOp({ type: 'PROPOSE_CONDITION_CHANGE', action: 'replace', ruleId: 'r1', rule: { ...rule, id: 'other' } }, store as any);
    applyAIOp({ type: 'PROPOSE_CONDITION_CHANGE', action: 'replace', ruleId: 'r1' }, store as any);
    expect(store.addPendingConditionChange).not.toHaveBeenCalled();
  });

  it('drops unknown actions and missing rule ids', () => {
    const store = makeStore();
    applyAIOp({ type: 'PROPOSE_CONDITION_CHANGE', action: 'rename', ruleId: 'r1' }, store as any);
    applyAIOp({ type: 'PROPOSE_CONDITION_CHANGE', action: 'delete' }, store as any);
    expect(store.addPendingConditionChange).not.toHaveBeenCalled();
  });
});
