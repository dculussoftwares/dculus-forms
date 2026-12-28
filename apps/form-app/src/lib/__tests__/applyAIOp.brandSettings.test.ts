// The barrel's circular validation import leaves this undefined under jest's CJS runner.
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

function makeStore(layout: Record<string, unknown> = {}) {
  return {
    pages: [{ id: 'page-1', fields: [{ id: 'f-1', type: 'text_input_field', label: 'Name' }] }],
    layout,
    updateLayout: jest.fn(),
    addPendingRecordProposal: jest.fn(),
  };
}

beforeEach(() => ((global as any).fetch as jest.Mock).mockClear());

describe('applyAIOp — PROPOSE_APPLY_BRAND_KIT (no immediate change)', () => {
  it('queues a link proposal keyed by toolCallId and never invalidates the schema', () => {
    const store = makeStore();
    applyAIOp(
      { type: 'PROPOSE_APPLY_BRAND_KIT', kitId: 'kit-a', kitName: 'Acme', previousKitName: null, rationale: 'brand' },
      store as any,
      'form-1',
      'call-1'
    );
    expect(store.addPendingRecordProposal).toHaveBeenCalledWith({
      id: 'call-1',
      formId: 'form-1',
      kind: 'brandKit',
      kitId: 'kit-a',
      kitName: 'Acme',
      previousKitName: null,
      rationale: 'brand',
    });
    expect(store.updateLayout).not.toHaveBeenCalled();
    expect((global as any).fetch).not.toHaveBeenCalled();
  });

  it('queues a detach proposal (kitId null)', () => {
    const store = makeStore();
    applyAIOp({ type: 'PROPOSE_APPLY_BRAND_KIT', kitId: null, kitName: null, previousKitName: 'Acme', rationale: '' }, store as any, 'form-1', 'call-2');
    expect(store.addPendingRecordProposal).toHaveBeenCalledWith(expect.objectContaining({ kind: 'brandKit', kitId: null, previousKitName: 'Acme' }));
  });

  it('drops a proposal with a malformed kit id', () => {
    const store = makeStore();
    applyAIOp({ type: 'PROPOSE_APPLY_BRAND_KIT', kitId: 42 }, store as any);
    expect(store.addPendingRecordProposal).not.toHaveBeenCalled();
  });
});

describe('applyAIOp — PROPOSE_SETTINGS_CHANGE (no immediate change)', () => {
  it('queues the settings payload and its change list', () => {
    const store = makeStore();
    const settings = { submissionLimits: { maxResponses: { enabled: true, limit: 100 } } };
    applyAIOp(
      { type: 'PROPOSE_SETTINGS_CHANGE', settings, changes: [{ setting: 'maxResponses', value: 100 }], rationale: 'cap' },
      store as any,
      'form-1',
      'call-3'
    );
    expect(store.addPendingRecordProposal).toHaveBeenCalledWith({
      id: 'call-3',
      formId: 'form-1',
      kind: 'settings',
      settings,
      changes: [{ setting: 'maxResponses', value: 100 }],
      rationale: 'cap',
    });
    expect((global as any).fetch).not.toHaveBeenCalled();
  });

  it('drops a proposal without settings or changes', () => {
    const store = makeStore();
    applyAIOp({ type: 'PROPOSE_SETTINGS_CHANGE', settings: {}, changes: [] }, store as any);
    applyAIOp({ type: 'PROPOSE_SETTINGS_CHANGE', changes: [{ setting: 'saveProgress', value: true }] }, store as any);
    expect(store.addPendingRecordProposal).not.toHaveBeenCalled();
  });
});

describe('applyAIOp — SET_THANK_YOU_MESSAGE', () => {
  it('replaces the thank-you screen and invalidates the schema cache', () => {
    const store = makeStore({ thankYouContent: '<h1>Thank you!</h1>' });
    const result = applyAIOp({ type: 'SET_THANK_YOU_MESSAGE', content: '<h1>Thanks!</h1><p>We reply in a day.</p>' }, store as any, 'form-1');
    expect(result).toBeUndefined();
    expect(store.updateLayout).toHaveBeenCalledWith({ thankYouContent: '<h1>Thanks!</h1><p>We reply in a day.</p>' });
    expect((global as any).fetch).toHaveBeenCalled();
  });

  it('keeps the old message when the new one drops a recall token', () => {
    const store = makeStore({ thankYouContent: '<p>Thanks {{f-1}}!</p>' });
    const result = applyAIOp({ type: 'SET_THANK_YOU_MESSAGE', content: '<p>Thanks!</p>' }, store as any, 'form-1');
    expect(result).toBe('THANK_YOU_RECALL_TOKENS_PRESERVED');
    expect(store.updateLayout).not.toHaveBeenCalled();
  });

  it('ignores an empty message', () => {
    const store = makeStore();
    applyAIOp({ type: 'SET_THANK_YOU_MESSAGE', content: '  ' }, store as any);
    expect(store.updateLayout).not.toHaveBeenCalled();
  });
});

describe('applyAIOp — UPDATE_LAYOUT on a form that follows a brand kit', () => {
  it('leaves the kit tokens alone but still applies other layout changes', () => {
    const store = makeStore({ tokens: { version: 1, primaryColor: '#111111', kitId: 'kit-a' } });
    applyAIOp({ type: 'UPDATE_LAYOUT', tokens: { primaryColor: '#ea580c' }, customCTAButtonName: 'Go' }, store as any);
    expect(store.updateLayout).toHaveBeenCalledWith({ customCTAButtonName: 'Go' });
  });

  it('applies tokens on a form without a kit', () => {
    const store = makeStore({ tokens: { version: 1, primaryColor: '#111111' } });
    applyAIOp({ type: 'UPDATE_LAYOUT', tokens: { primaryColor: '#ea580c' } }, store as any);
    expect(store.updateLayout).toHaveBeenCalledWith({ tokens: { version: 1, primaryColor: '#ea580c' } });
  });
});
