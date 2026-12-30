// The barrel's circular validation import leaves this undefined under jest's CJS runner.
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

function makeStore(layout: Record<string, unknown> = {}) {
  return {
    pages: [{ id: 'page-1', fields: [{ id: 'f-1', type: 'text_input_field', label: 'Name' }] }],
    layout,
    updateLayout: jest.fn(),
    syncFromYDoc: jest.fn(),
  };
}

beforeEach(() => ((global as any).fetch as jest.Mock).mockClear());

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

  it('drops a quoted answer when the user asked for that', () => {
    const store = makeStore({ thankYouContent: '<p>Thanks {{f-1}}!</p>', content: '<p>Hi {{f-1}}</p>' });
    applyAIOp({ type: 'SET_THANK_YOU_MESSAGE', content: '<p>Thanks!</p>', removeRecall: true }, store as any, 'form-1');
    applyAIOp({ type: 'UPDATE_LAYOUT', content: '<p>Hi</p>', removeRecall: true }, store as any, 'form-1');
    expect(store.updateLayout.mock.calls).toEqual([[{ thankYouContent: '<p>Thanks!</p>' }], [{ content: '<p>Hi</p>' }]]);
  });

  it('reports a part of a batch that was not applied, and still applies the rest', () => {
    const store = makeStore({ thankYouContent: '<p>Thanks {{f-1}}!</p>' });
    const ops = [{ type: 'SET_THANK_YOU_MESSAGE', content: '<p>Thanks!</p>' }, { type: 'UPDATE_LAYOUT', customCTAButtonName: 'Go' }];
    expect(applyAIOp({ type: 'BATCH', ops }, store as any, 'form-1')).toBe('THANK_YOU_RECALL_TOKENS_PRESERVED');
    expect(store.updateLayout).toHaveBeenCalledWith({ customCTAButtonName: 'Go' });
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
