import { FieldType } from '@dculus/types';

// The barrel's circular validation import leaves this undefined under jest's CJS runner.
jest.mock('@dculus/types', () => ({
  ...jest.requireActual('@dculus/types'),
  sanitizeDesignTokens: jest.requireActual('@dculus/types/validation').sanitizeDesignTokens,
  sanitizeCardOptions: jest.requireActual('@dculus/types/validation').sanitizeCardOptions,
}));

// Mock config so the test never evaluates import.meta.env (Jest can't parse it).
let mockCardFormsEnabled = true;
jest.mock('../config', () => ({
  getApiBaseUrl: () => 'http://localhost:4000',
  isCardFormsEnabled: () => mockCardFormsEnabled,
}));
// fetch is called fire-and-forget on real mutations; stub it.
(global as any).fetch = jest.fn(() => Promise.resolve({ ok: true }));

import { applyAIOp, relabelMatrixItems } from '../applyAIOp';

function makeStore(overrides = {}) {
  return {
    pages: [
      {
        id: 'page-1',
        fields: [
          { id: 'f-1', type: FieldType.TEXT_INPUT_FIELD, label: 'Name', required: true },
          { id: 'f-2', type: FieldType.SELECT_FIELD, label: 'Country', required: false },
        ],
      },
      {
        id: 'page-2',
        fields: [
          { id: 'f-3', type: FieldType.EMAIL_FIELD, label: 'Email', required: true },
        ],
      },
    ],
    addField: jest.fn(),
    addFieldAtIndex: jest.fn(),
    updateField: jest.fn(),
    removeField: jest.fn(),
    reorderFields: jest.fn(),
    updateLayout: jest.fn(),
    updatePageTitle: jest.fn(),
    reorderPages: jest.fn(),
    addPageAtPosition: jest.fn(),
    removePage: jest.fn(),
    moveFieldBetweenPages: jest.fn(),
    convertFieldType: jest.fn(),
    setAIHighlightedFieldId: jest.fn(),
    setPendingValidationSuggestions: jest.fn(),
    addPendingConditionSuggestion: jest.fn(),
    addPendingDestructiveAction: jest.fn(),
    addPendingPluginProposal: jest.fn(),
    addPendingAutomationProposal: jest.fn(),
    ...overrides,
  };
}

describe('applyAIOp — ADD_FIELD', () => {
  it('appends to page-1 when insertAfterFieldId is null', () => {
    const store = makeStore();
    applyAIOp({ type: 'ADD_FIELD', pageId: 'page-1', insertAfterFieldId: null, fieldType: 'text', label: 'Last Name', required: false, placeholder: null, options: null }, store as any);
    expect(store.addField).toHaveBeenCalledWith('page-1', FieldType.TEXT_INPUT_FIELD, expect.objectContaining({ label: 'Last Name', required: false }));
  });

  it('inserts at correct index when insertAfterFieldId is provided', () => {
    const store = makeStore();
    applyAIOp({ type: 'ADD_FIELD', pageId: 'page-1', insertAfterFieldId: 'f-1', fieldType: 'email', label: 'Email', required: true, placeholder: null, options: null }, store as any);
    // f-1 is at index 0, so insert at index 1
    expect(store.addFieldAtIndex).toHaveBeenCalledWith('page-1', FieldType.EMAIL_FIELD, expect.objectContaining({ label: 'Email' }), 1);
  });

  it('skips (does not add) when pageId is not found', () => {
    const store = makeStore();
    applyAIOp({ type: 'ADD_FIELD', pageId: 'nonexistent', insertAfterFieldId: null, fieldType: 'text', label: 'X', required: false, placeholder: null, options: null }, store as any);
    expect(store.addField).not.toHaveBeenCalled();
    expect(store.addFieldAtIndex).not.toHaveBeenCalled();
  });

  it('passes options for choice fields', () => {
    const store = makeStore();
    applyAIOp({ type: 'ADD_FIELD', pageId: 'page-1', insertAfterFieldId: null, fieldType: 'select', label: 'Size', required: false, placeholder: null, options: ['S', 'M', 'L'] }, store as any);
    expect(store.addField).toHaveBeenCalledWith('page-1', FieldType.SELECT_FIELD, expect.objectContaining({ options: ['S', 'M', 'L'] }));
  });

  it('attaches an answer key when correctAnswers is present (quiz question)', () => {
    const store = makeStore();
    applyAIOp({ type: 'ADD_FIELD', pageId: 'page-1', insertAfterFieldId: null, fieldType: 'radio', label: 'Capital of France?', required: true, placeholder: null, options: ['Berlin', 'Paris', 'Rome'], correctAnswers: ['Paris'] }, store as any);
    expect(store.addField).toHaveBeenCalledWith('page-1', FieldType.RADIO_FIELD, expect.objectContaining({
      options: ['Berlin', 'Paris', 'Rome'],
      grading: { mode: 'exact', pointValue: 1, acceptedAnswers: ['Paris'] },
    }));
  });

  it('creates a hidden field with its URL parameter, never required and without a placeholder', () => {
    const store = makeStore();
    applyAIOp({ type: 'ADD_FIELD', pageId: 'page-1', insertAfterFieldId: null, fieldType: 'hidden', label: 'Source', required: true, placeholder: 'x', options: null, paramName: 'utm_source' }, store as any);
    expect(store.addField).toHaveBeenCalledWith('page-1', FieldType.HIDDEN_FIELD, expect.objectContaining({
      label: 'Source',
      required: false,
      placeholder: '',
      paramName: 'utm_source',
    }));
  });

  it('creates time and yes/no fields without a placeholder and keeps their settings', () => {
    const store = makeStore();
    applyAIOp({ type: 'ADD_FIELD', pageId: 'page-1', insertAfterFieldId: null, fieldType: 'time', label: 'Pickup', required: false, placeholder: 'x', options: null, minTime: '09:00', maxTime: '17:00' }, store as any);
    expect(store.addField).toHaveBeenCalledWith('page-1', FieldType.TIME_FIELD, expect.objectContaining({
      placeholder: '', minTime: '09:00', maxTime: '17:00', timeFormat: '12h',
    }));
    applyAIOp({ type: 'ADD_FIELD', pageId: 'page-1', insertAfterFieldId: null, fieldType: 'yesNo', label: 'Agree', required: false, placeholder: 'x', options: null, yesLabel: 'Agreed', noLabel: 'Declined' }, store as any);
    expect(store.addField).toHaveBeenCalledWith('page-1', FieldType.YES_NO_FIELD, expect.objectContaining({
      placeholder: '', yesLabel: 'Agreed', noLabel: 'Declined',
    }));
  });

  it('creates a matrix with default scale and a signature without a placeholder', () => {
    const store = makeStore();
    applyAIOp({ type: 'ADD_FIELD', pageId: 'page-1', insertAfterFieldId: null, fieldType: 'matrix', label: 'Rate us', required: true, placeholder: 'x', options: null, rows: ['Service', 'Price'] }, store as any);
    const [, type, data] = (store.addField as jest.Mock).mock.calls.at(-1)!;
    expect(type).toBe(FieldType.MATRIX_FIELD);
    expect(data.placeholder).toBe('');
    expect(data.rows.map((r: any) => r.label)).toEqual(['Service', 'Price']);
    expect(data.columns).toHaveLength(5);
    expect(data.requireAllRows).toBe(true);
    applyAIOp({ type: 'ADD_FIELD', pageId: 'page-1', insertAfterFieldId: null, fieldType: 'signature', label: 'Sign here', required: true, placeholder: 'x', options: null }, store as any);
    expect(store.addField).toHaveBeenLastCalledWith('page-1', FieldType.SIGNATURE_FIELD, expect.objectContaining({ placeholder: '', allowTyped: true }));
  });

  it('keeps matrix row ids when an AI update renames or reorders rows', () => {
    const store = makeStore();
    (store.pages as any[])[0].fields = [{
      id: 'm1', type: FieldType.MATRIX_FIELD, label: 'Rate',
      rows: [{ id: 'r1', label: 'Service' }, { id: 'r2', label: 'Price' }],
      columns: [{ id: 'c1', label: 'Poor' }, { id: 'c2', label: 'Good' }],
    }];
    applyAIOp({ type: 'UPDATE_FIELDS', fieldIds: ['m1'], updates: { rows: ['Price', 'Service', 'Speed'] } }, store as any);
    const updates = (store.updateField as jest.Mock).mock.calls.at(-1)![2];
    expect(updates.rows.slice(0, 2)).toEqual([{ id: 'r2', label: 'Price' }, { id: 'r1', label: 'Service' }]);
    expect(updates.rows[2].label).toBe('Speed');
    expect(['r1', 'r2']).not.toContain(updates.rows[2].id);
  });

  it('creates an address with every part shown unless the AI narrows it, and no placeholder', () => {
    const store = makeStore();
    applyAIOp({ type: 'ADD_FIELD', pageId: 'page-1', insertAfterFieldId: null, fieldType: 'address', label: 'Home', required: false, placeholder: 'x', options: null }, store as any);
    expect(store.addField).toHaveBeenCalledWith('page-1', FieldType.ADDRESS_FIELD, expect.objectContaining({
      placeholder: '',
      shownParts: ['line1', 'line2', 'city', 'state', 'postalCode', 'country'],
      requiredParts: ['line1', 'city', 'country'],
    }));
    applyAIOp({ type: 'ADD_FIELD', pageId: 'page-1', insertAfterFieldId: null, fieldType: 'address', label: 'Ship to', required: false, placeholder: null, options: null, shownParts: ['city', 'country'], requiredParts: ['country'], defaultCountry: 'India' }, store as any);
    expect(store.addField).toHaveBeenCalledWith('page-1', FieldType.ADDRESS_FIELD, expect.objectContaining({
      shownParts: ['city', 'country'], requiredParts: ['country'], defaultCountry: 'India',
    }));
  });

  it('creates a ranking with its options and no placeholder', () => {
    const store = makeStore();
    applyAIOp({ type: 'ADD_FIELD', pageId: 'page-1', insertAfterFieldId: null, fieldType: 'ranking', label: 'Priorities', required: false, placeholder: 'x', options: ['Speed', 'Price'] }, store as any);
    expect(store.addField).toHaveBeenCalledWith('page-1', FieldType.RANKING_FIELD, expect.objectContaining({
      placeholder: '', options: ['Speed', 'Price'],
    }));
  });

  it('copies an address with its settings and a ranking with its options', () => {
    const store = makeStore({
      pages: [
        {
          id: 'page-1',
          fields: [
            { id: 'addr', type: 'address_field', label: 'Home', shownParts: ['city'], requiredParts: ['city'], defaultCountry: 'India' },
            { id: 'rank', type: 'ranking_field', label: 'Order', options: ['A', 'B'] },
          ],
        },
        { id: 'page-2', fields: [] },
      ],
    });
    applyAIOp({ type: 'RELOCATE_FIELD', fieldId: 'addr', targetPageId: 'page-2', insertAfterFieldId: null, mode: 'copy' }, store as any);
    expect(store.addField).toHaveBeenCalledWith('page-2', FieldType.ADDRESS_FIELD, expect.objectContaining({
      shownParts: ['city'], requiredParts: ['city'], defaultCountry: 'India',
    }));
    applyAIOp({ type: 'RELOCATE_FIELD', fieldId: 'rank', targetPageId: 'page-2', insertAfterFieldId: null, mode: 'copy' }, store as any);
    expect(store.addField).toHaveBeenCalledWith('page-2', FieldType.RANKING_FIELD, expect.objectContaining({ options: ['A', 'B'] }));
  });

  it('maps the url token to a URL field', () => {
    const store = makeStore();
    applyAIOp({ type: 'ADD_FIELD', pageId: 'page-1', insertAfterFieldId: null, fieldType: 'url', label: 'Site', required: false, placeholder: null, options: null }, store as any);
    expect(store.addField).toHaveBeenCalledWith('page-1', FieldType.URL_FIELD, expect.anything());
  });

  it('attaches no grading when correctAnswers is absent', () => {
    const store = makeStore();
    applyAIOp({ type: 'ADD_FIELD', pageId: 'page-1', insertAfterFieldId: null, fieldType: 'radio', label: 'Colour', required: false, placeholder: null, options: ['Red', 'Blue'] }, store as any);
    expect(store.addField).toHaveBeenCalledWith('page-1', FieldType.RADIO_FIELD, expect.not.objectContaining({ grading: expect.anything() }));
  });
});

describe('applyAIOp — UPDATE_FIELDS', () => {
  it('finds the page by fieldId and calls updateField (single)', () => {
    const store = makeStore();
    applyAIOp({ type: 'UPDATE_FIELDS', fieldIds: ['f-3'], updates: { label: 'Work Email' } }, store as any);
    expect(store.updateField).toHaveBeenCalledWith('page-2', 'f-3', { label: 'Work Email' });
  });

  it('loops over all fieldIds (bulk)', () => {
    const store = makeStore();
    applyAIOp({ type: 'UPDATE_FIELDS', fieldIds: ['f-1', 'f-3'], updates: { required: true } }, store as any);
    expect(store.updateField).toHaveBeenCalledWith('page-1', 'f-1', { required: true });
    expect(store.updateField).toHaveBeenCalledWith('page-2', 'f-3', { required: true });
  });

  it('skips fieldIds that are not found', () => {
    const store = makeStore();
    applyAIOp({ type: 'UPDATE_FIELDS', fieldIds: ['unknown'], updates: { label: 'X' } }, store as any);
    expect(store.updateField).not.toHaveBeenCalled();
  });

  it('clears placeholder/hint on null and never blanks the label or required flag', () => {
    const store = makeStore();
    applyAIOp(
      { type: 'UPDATE_FIELDS', fieldIds: ['f-1'], updates: { label: null, required: null, placeholder: null, hint: null } },
      store as any
    );
    expect(store.updateField).toHaveBeenCalledWith('page-1', 'f-1', { placeholder: '', hint: '' });
  });

  it('ignores a blank label and skips an update left empty', () => {
    const store = makeStore();
    applyAIOp({ type: 'UPDATE_FIELDS', fieldIds: ['f-1'], updates: { label: '  ' } }, store as any);
    expect(store.updateField).not.toHaveBeenCalled();
  });

  it('keeps null on keys where it means "clear" (e.g. lowLabel)', () => {
    const store = makeStore();
    applyAIOp({ type: 'UPDATE_FIELDS', fieldIds: ['f-1'], updates: { lowLabel: null } }, store as any);
    expect(store.updateField).toHaveBeenCalledWith('page-1', 'f-1', { lowLabel: null });
  });
});

describe('applyAIOp — UPDATE_FIELDS_BATCH', () => {
  it('applies different updates to each field', () => {
    const store = makeStore();
    applyAIOp(
      {
        type: 'UPDATE_FIELDS_BATCH',
        items: [
          { fieldId: 'f-1', updates: { label: 'பெயர்', placeholder: null } },
          { fieldId: 'f-3', updates: { label: 'மின்னஞ்சல்' } },
        ],
      },
      store as any
    );
    expect(store.updateField).toHaveBeenCalledWith('page-1', 'f-1', { label: 'பெயர்', placeholder: '' });
    expect(store.updateField).toHaveBeenCalledWith('page-2', 'f-3', { label: 'மின்னஞ்சல்' });
    expect(store.setAIHighlightedFieldId).toHaveBeenCalledWith('f-3');
  });

  it('skips unknown fields and malformed items without throwing', () => {
    const store = makeStore();
    applyAIOp(
      { type: 'UPDATE_FIELDS_BATCH', items: [null, { fieldId: 'nope', updates: { label: 'X' } }, { fieldId: 'f-2', updates: { required: true } }] },
      store as any
    );
    expect(store.updateField).toHaveBeenCalledTimes(1);
    expect(store.updateField).toHaveBeenCalledWith('page-1', 'f-2', { required: true });
  });

  it('invalidates the schema cache like other mutations', () => {
    const store = makeStore();
    (global as any).fetch.mockClear();
    applyAIOp({ type: 'UPDATE_FIELDS_BATCH', items: [{ fieldId: 'f-1', updates: { label: 'A' } }] }, store as any, 'form-1');
    expect((global as any).fetch).toHaveBeenCalled();
  });
});

describe('applyAIOp — PROPOSE_DELETE_FIELDS (no immediate delete)', () => {
  it('enqueues a delete-fields confirmation and does NOT remove anything', () => {
    const store = makeStore();
    applyAIOp(
      { type: 'PROPOSE_DELETE_FIELDS', fields: [{ fieldId: 'f-2', label: 'Country', responseCount: 3 }] },
      store as any,
      undefined,
      'call-1'
    );
    expect(store.removeField).not.toHaveBeenCalled();
    expect(store.addPendingDestructiveAction).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'call-1', kind: 'delete-fields' })
    );
  });

  it('drops fields that no longer exist before enqueuing', () => {
    const store = makeStore();
    applyAIOp(
      { type: 'PROPOSE_DELETE_FIELDS', fields: [
        { fieldId: 'f-1', label: 'Name', responseCount: 0 },
        { fieldId: 'gone', label: 'Gone', responseCount: 0 },
      ] },
      store as any,
      undefined,
      'call-2'
    );
    const action = (store.addPendingDestructiveAction as jest.Mock).mock.calls[0][0];
    expect(action.fields.map((f: any) => f.fieldId)).toEqual(['f-1']);
  });

  it('does not enqueue when no proposed field exists', () => {
    const store = makeStore();
    applyAIOp(
      { type: 'PROPOSE_DELETE_FIELDS', fields: [{ fieldId: 'gone', label: 'Gone', responseCount: 0 }] },
      store as any,
      undefined,
      'call-3'
    );
    expect(store.addPendingDestructiveAction).not.toHaveBeenCalled();
  });
});

describe('applyAIOp — PROPOSE_FIELD_TYPE_CHANGE (no immediate change)', () => {
  it('enqueues a convert confirmation and does NOT convert', () => {
    const store = makeStore();
    applyAIOp(
      { type: 'PROPOSE_FIELD_TYPE_CHANGE', fieldId: 'f-1', label: 'Name', currentType: 'text', newFieldType: 'select', responseCount: 2 },
      store as any,
      undefined,
      'call-4'
    );
    expect(store.convertFieldType).not.toHaveBeenCalled();
    expect(store.addPendingDestructiveAction).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'call-4', kind: 'convert', fieldId: 'f-1', newFieldType: 'select' })
    );
  });

  it('does nothing when the field does not exist', () => {
    const store = makeStore();
    applyAIOp(
      { type: 'PROPOSE_FIELD_TYPE_CHANGE', fieldId: 'gone', label: 'X', currentType: 'text', newFieldType: 'email', responseCount: 0 },
      store as any,
      undefined,
      'call-5'
    );
    expect(store.addPendingDestructiveAction).not.toHaveBeenCalled();
  });
});

describe('applyAIOp — PROPOSE_CONDITION_RULE (no immediate add)', () => {
  const rule = {
    id: 'condition-1', enabled: true, combinator: 'all',
    terms: [{ fieldId: 'f-2', operator: 'equals', value: 'India' }],
    actions: [{ type: 'showField', fieldIds: ['f-1'] }],
  };

  it('queues a sanitized suggestion and never adds a rule directly', () => {
    const store = makeStore();
    applyAIOp({ type: 'PROPOSE_CONDITION_RULE', rule, rationale: 'Only show this in India.' }, store as any, undefined, 'call-condition');
    expect(store.addPendingConditionSuggestion).toHaveBeenCalledWith({
      id: 'call-condition', rule, rationale: 'Only show this in India.',
    });
  });

  it('drops malformed rules before they reach pending suggestions', () => {
    const store = makeStore();
    applyAIOp({ type: 'PROPOSE_CONDITION_RULE', rule: { ...rule, combinator: 'invalid' }, rationale: 'Bad rule' }, store as any);
    expect(store.addPendingConditionSuggestion).not.toHaveBeenCalled();
  });
});

describe('applyAIOp — plugin proposals (no immediate mutation, no schema invalidation)', () => {
  it('queues a create-plugin proposal keyed by toolCallId', () => {
    const store = makeStore();
    ((global as any).fetch as jest.Mock).mockClear();
    applyAIOp({
      type: 'PROPOSE_CREATE_PLUGIN',
      pluginType: 'webhook',
      name: 'CRM sync',
      config: { type: 'webhook', url: 'https://example.com/hook' },
      events: ['form.submitted'],
      rationale: 'Send submissions to the CRM.',
    }, store as any, 'form-1', 'call-plugin-1');
    expect(store.addPendingPluginProposal).toHaveBeenCalledWith({
      id: 'call-plugin-1',
      kind: 'create',
      pluginType: 'webhook',
      name: 'CRM sync',
      config: { type: 'webhook', url: 'https://example.com/hook' },
      events: ['form.submitted'],
      rationale: 'Send submissions to the CRM.',
    });
    // Proposals never invalidate the backend schema cache — nothing changed yet.
    expect((global as any).fetch).not.toHaveBeenCalled();
  });

  it('drops a create proposal missing its essential parts', () => {
    const store = makeStore();
    applyAIOp({ type: 'PROPOSE_CREATE_PLUGIN', pluginType: 'webhook' }, store as any);
    expect(store.addPendingPluginProposal).not.toHaveBeenCalled();
  });

  it('queues an update-plugin proposal', () => {
    const store = makeStore();
    applyAIOp({
      type: 'PROPOSE_UPDATE_PLUGIN',
      pluginId: 'pl-1',
      pluginType: 'webhook',
      name: 'CRM sync',
      updates: { enabled: false },
      rationale: 'Turn it off.',
    }, store as any, 'form-1', 'call-plugin-2');
    expect(store.addPendingPluginProposal).toHaveBeenCalledWith(expect.objectContaining({
      id: 'call-plugin-2', kind: 'update', pluginId: 'pl-1', updates: { enabled: false },
    }));
  });

  it('queues a delete-plugin proposal', () => {
    const store = makeStore();
    applyAIOp({
      type: 'PROPOSE_DELETE_PLUGIN',
      pluginId: 'pl-2',
      pluginType: 'email',
      name: 'Notify team',
      rationale: 'No longer needed.',
    }, store as any, 'form-1', 'call-plugin-3');
    expect(store.addPendingPluginProposal).toHaveBeenCalledWith(expect.objectContaining({
      id: 'call-plugin-3', kind: 'delete', pluginId: 'pl-2', name: 'Notify team',
    }));
  });
});

describe('applyAIOp — REORDER (fields)', () => {
  it('calls reorderFields to move each field to its target index', () => {
    const store = makeStore();
    // Desired: f-2 first, then f-1
    applyAIOp({ type: 'REORDER', scope: 'fields', pageId: 'page-1', ids: ['f-2', 'f-1'] }, store as any);
    // f-2 is at index 1 and needs to move to index 0
    expect(store.reorderFields).toHaveBeenCalledWith('page-1', 1, 0);
  });
});

describe('applyAIOp — UPDATE_LAYOUT form style', () => {
  beforeEach(() => {
    mockCardFormsEnabled = true;
  });

  it('applies pageMode and sanitized card options', () => {
    const store = makeStore();
    applyAIOp(
      { type: 'UPDATE_LAYOUT', pageMode: 'cards', cards: { autoAdvance: false, bogus: 1 } as any },
      store as any
    );
    expect(store.updateLayout).toHaveBeenCalledWith({ pageMode: 'cards', cards: { autoAdvance: false } });
  });

  it('merges card options over the existing ones', () => {
    const store = makeStore();
    (store as any).layout = { cards: { autoAdvance: false } };
    applyAIOp({ type: 'UPDATE_LAYOUT', cards: { progressStyle: 'fraction' } }, store as any);
    expect(store.updateLayout).toHaveBeenCalledWith({ cards: { autoAdvance: false, progressStyle: 'fraction' } });
  });

  it('ignores an invalid pageMode and garbage card options', () => {
    const store = makeStore();
    applyAIOp({ type: 'UPDATE_LAYOUT', pageMode: 'single_page' as any, cards: { progressStyle: 'ring' } as any }, store as any);
    expect(store.updateLayout).not.toHaveBeenCalled();
  });

  it('ignores form style when card forms are disabled', () => {
    mockCardFormsEnabled = false;
    const store = makeStore();
    applyAIOp({ type: 'UPDATE_LAYOUT', pageMode: 'cards', cards: { autoAdvance: false } }, store as any);
    expect(store.updateLayout).not.toHaveBeenCalled();
  });
});

describe('applyAIOp — UPDATE_LAYOUT', () => {
  it('passes only content and customCTAButtonName — strips type field', () => {
    const store = makeStore();
    applyAIOp({ type: 'UPDATE_LAYOUT', content: '<h1>Hi</h1>', customCTAButtonName: 'Go' }, store as any);
    expect(store.updateLayout).toHaveBeenCalledWith({ content: '<h1>Hi</h1>', customCTAButtonName: 'Go' });
    // The type field must NOT be passed
    const callArg = (store.updateLayout as jest.Mock).mock.calls[0][0];
    expect(callArg).not.toHaveProperty('type');
  });

  it('omits undefined keys', () => {
    const store = makeStore();
    applyAIOp({ type: 'UPDATE_LAYOUT', customCTAButtonName: 'Submit' }, store as any);
    const callArg = (store.updateLayout as jest.Mock).mock.calls[0][0];
    expect(callArg).toEqual({ customCTAButtonName: 'Submit' });
  });

  it('rejects intro content that removes existing answer references', () => {
    const store = makeStore();
    (store as any).layout = {
      content: '<p>Welcome <span data-beautiful-mention="true" data-value="name">@Name</span>!</p>',
    };

    const result = applyAIOp(
      { type: 'UPDATE_LAYOUT', content: '<p>Welcome!</p>' },
      store as any
    );

    expect(result).toBe('INTRO_RECALL_TOKENS_PRESERVED');
    expect(store.updateLayout).not.toHaveBeenCalled();
  });

  it('preserves repeated answer references and still applies other layout changes', () => {
    const store = makeStore();
    (store as any).layout = { content: '<p>{{name}} and {{name}}</p>' };

    const result = applyAIOp(
      {
        type: 'UPDATE_LAYOUT',
        content: '<p>{{name}}</p>',
        customCTAButtonName: 'Continue',
      },
      store as any
    );

    expect(result).toBe('INTRO_RECALL_TOKENS_PRESERVED');
    expect(store.updateLayout).toHaveBeenCalledWith({ customCTAButtonName: 'Continue' });
  });

  it('accepts intro content that preserves every existing answer reference', () => {
    const store = makeStore();
    (store as any).layout = { content: '<p>Welcome {{name}}!</p>' };

    const result = applyAIOp(
      { type: 'UPDATE_LAYOUT', content: '<h1>Hello {{name}}!</h1>' },
      store as any
    );

    expect(result).toBeUndefined();
    expect(store.updateLayout).toHaveBeenCalledWith({ content: '<h1>Hello {{name}}!</h1>' });
  });
});

describe('applyAIOp — UPDATE_LAYOUT tokens', () => {
  it('merges AI tokens over existing tokens and drops invalid values', () => {
    const store = makeStore();
    (store as any).layout = { tokens: { version: 1, primaryColor: '#111111', radius: 'md' } };
    applyAIOp({ type: 'UPDATE_LAYOUT', tokens: { primaryColor: '#ea580c', headingFont: 'not-a-font' } }, store as any);
    expect(store.updateLayout).toHaveBeenCalledWith({
      tokens: { version: 1, primaryColor: '#ea580c', radius: 'md' },
    });
  });
});

describe('applyAIOp — RENAME_PAGE', () => {
  it('calls updatePageTitle with correct args', () => {
    const store = makeStore();
    applyAIOp({ type: 'RENAME_PAGE', pageId: 'page-1', newTitle: 'Basic Info' }, store as any);
    expect(store.updatePageTitle).toHaveBeenCalledWith('page-1', 'Basic Info');
  });

  it('does nothing when pageId not found', () => {
    const store = makeStore();
    applyAIOp({ type: 'RENAME_PAGE', pageId: 'unknown', newTitle: 'X' }, store as any);
    expect(store.updatePageTitle).not.toHaveBeenCalled();
  });
});

describe('applyAIOp — REORDER (pages)', () => {
  it('calls reorderPages to move page to target index', () => {
    const store = makeStore();
    // Desired: page-2 first, then page-1
    applyAIOp({ type: 'REORDER', scope: 'pages', ids: ['page-2', 'page-1'] }, store as any);
    expect(store.reorderPages).toHaveBeenCalledWith(1, 0);
  });

  it('does nothing when order is already correct', () => {
    const store = makeStore();
    applyAIOp({ type: 'REORDER', scope: 'pages', ids: ['page-1', 'page-2'] }, store as any);
    expect(store.reorderPages).not.toHaveBeenCalled();
  });
});

describe('applyAIOp — ADD_PAGE', () => {
  it('calls addPageAtPosition with title, null insertAfterPageId and pre-generated pageId', () => {
    const store = makeStore();
    applyAIOp({ type: 'ADD_PAGE', pageId: 'page-new', title: 'Step 2', insertAfterPageId: null }, store as any);
    expect(store.addPageAtPosition).toHaveBeenCalledWith('Step 2', null, 'page-new');
  });

  it('calls addPageAtPosition with insertAfterPageId when provided', () => {
    const store = makeStore();
    applyAIOp({ type: 'ADD_PAGE', pageId: 'page-new', title: 'Middle', insertAfterPageId: 'page-1' }, store as any);
    expect(store.addPageAtPosition).toHaveBeenCalledWith('Middle', 'page-1', 'page-new');
  });

  it('falls back to "New Page" when title is undefined', () => {
    const store = makeStore();
    applyAIOp({ type: 'ADD_PAGE', pageId: 'page-new', title: undefined, insertAfterPageId: null }, store as any);
    expect(store.addPageAtPosition).toHaveBeenCalledWith('New Page', null, 'page-new');
  });
});

describe('applyAIOp — PROPOSE_DELETE_PAGE (no immediate delete)', () => {
  it('enqueues a delete-page confirmation and does NOT remove the page', () => {
    const store = makeStore();
    applyAIOp(
      { type: 'PROPOSE_DELETE_PAGE', pageId: 'page-2', pageTitle: 'Contact', fieldCount: 1, responseCount: 4 },
      store as any,
      undefined,
      'call-6'
    );
    expect(store.removePage).not.toHaveBeenCalled();
    expect(store.addPendingDestructiveAction).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'call-6', kind: 'delete-page', pageId: 'page-2', fieldCount: 1, responseCount: 4 })
    );
  });

  it('does nothing when the page does not exist', () => {
    const store = makeStore();
    applyAIOp(
      { type: 'PROPOSE_DELETE_PAGE', pageId: 'nonexistent', pageTitle: 'X', fieldCount: 0, responseCount: 0 },
      store as any,
      undefined,
      'call-7'
    );
    expect(store.addPendingDestructiveAction).not.toHaveBeenCalled();
  });
});

describe('applyAIOp — slider and image choice', () => {
  it('maps the slider token and its range onto the field data, with no placeholder', () => {
    const store = makeStore();
    applyAIOp({ type: 'ADD_FIELD', pageId: 'page-1', insertAfterFieldId: null, fieldType: 'slider', label: 'Pain', required: false, placeholder: 'x', options: null, sliderMin: 1, sliderMax: 10, sliderStep: 1, lowLabel: 'None', highLabel: 'Worst' }, store as any);
    expect(store.addField).toHaveBeenCalledWith('page-1', FieldType.SLIDER_FIELD, expect.objectContaining({
      placeholder: '', minValue: 1, maxValue: 10, step: 1, lowLabel: 'None', highLabel: 'Worst', showValue: true,
    }));
  });

  it('defaults a slider to 0-100 in steps of 1', () => {
    const store = makeStore();
    applyAIOp({ type: 'ADD_FIELD', pageId: 'page-1', insertAfterFieldId: null, fieldType: 'slider', label: 'Mood', required: false, placeholder: null, options: null }, store as any);
    expect(store.addField).toHaveBeenCalledWith('page-1', FieldType.SLIDER_FIELD, expect.objectContaining({ minValue: 0, maxValue: 100, step: 1 }));
  });

  it('creates an image choice field with one empty picture slot per option and an answer key', () => {
    const store = makeStore();
    applyAIOp({ type: 'ADD_FIELD', pageId: 'page-1', insertAfterFieldId: null, fieldType: 'imageChoice', label: 'Pet', required: false, placeholder: null, options: ['Cat', 'Dog'], multiple: true, correctAnswers: ['Cat'] }, store as any);
    expect(store.addField).toHaveBeenCalledWith('page-1', FieldType.IMAGE_CHOICE_FIELD, expect.objectContaining({
      placeholder: '', options: ['Cat', 'Dog'], optionImages: ['', ''], multiple: true,
      grading: expect.objectContaining({ mode: 'set', acceptedAnswers: ['Cat'] }),
    }));
  });

  it('maps both types from their stored names', () => {
    const store = makeStore();
    applyAIOp({ type: 'ADD_FIELD', pageId: 'page-1', insertAfterFieldId: null, fieldType: 'slider_field', label: 'S', required: false, placeholder: null, options: null }, store as any);
    expect(store.addField).toHaveBeenCalledWith('page-1', FieldType.SLIDER_FIELD, expect.anything());
    applyAIOp({ type: 'ADD_FIELD', pageId: 'page-1', insertAfterFieldId: null, fieldType: 'IMAGE_CHOICE_FIELD', label: 'I', required: false, placeholder: null, options: null }, store as any);
    expect(store.addField).toHaveBeenCalledWith('page-1', FieldType.IMAGE_CHOICE_FIELD, expect.objectContaining({ options: ['Option 1', 'Option 2'] }));
  });

  it('renames the slider range keys on update', () => {
    const store = makeStore();
    applyAIOp({ type: 'UPDATE_FIELDS', fieldIds: ['f-1'], updates: { sliderMin: 5, sliderMax: 20, step: 5 } }, store as any);
    expect(store.updateField).toHaveBeenCalledWith('page-1', 'f-1', { minValue: 5, maxValue: 20, step: 5 });
  });

  it('keeps the pictures of the options that stay when an image choice is renamed or reordered', () => {
    const store = makeStore({
      pages: [{
        id: 'page-1',
        fields: [{ id: 'img', type: FieldType.IMAGE_CHOICE_FIELD, options: ['Cat', 'Dog'], optionImages: ['https://x.test/cat.png', 'https://x.test/dog.png'] }],
      }],
    });
    applyAIOp({ type: 'UPDATE_FIELDS', fieldIds: ['img'], updates: { options: ['Dog', 'Bird', 'Cat'] } }, store as any);
    expect(store.updateField).toHaveBeenCalledWith('page-1', 'img', {
      options: ['Dog', 'Bird', 'Cat'],
      optionImages: ['https://x.test/dog.png', '', 'https://x.test/cat.png'],
    });
  });

  it('copies the slider and image choice settings with RELOCATE_FIELD', () => {
    const store = makeStore({
      pages: [
        { id: 'page-1', fields: [
          { id: 's', type: FieldType.SLIDER_FIELD, label: 'S', minValue: 2, maxValue: 8, step: 2, showValue: false, lowLabel: 'lo', highLabel: 'hi' },
          { id: 'i', type: FieldType.IMAGE_CHOICE_FIELD, label: 'I', options: ['A', 'B'], optionImages: ['https://x.test/a.png', ''], multiple: true },
        ] },
        { id: 'page-2', fields: [] },
      ],
    });
    applyAIOp({ type: 'RELOCATE_FIELD', mode: 'copy', fieldId: 's', targetPageId: 'page-2' }, store as any);
    expect(store.addField).toHaveBeenCalledWith('page-2', FieldType.SLIDER_FIELD, expect.objectContaining({
      minValue: 2, maxValue: 8, step: 2, showValue: false, lowLabel: 'lo', highLabel: 'hi',
    }));
    applyAIOp({ type: 'RELOCATE_FIELD', mode: 'copy', fieldId: 'i', targetPageId: 'page-2' }, store as any);
    expect(store.addField).toHaveBeenCalledWith('page-2', FieldType.IMAGE_CHOICE_FIELD, expect.objectContaining({
      options: ['A', 'B'], optionImages: ['https://x.test/a.png', ''], multiple: true,
    }));
  });
});

describe('applyAIOp — review fixes for slider and image choice', () => {
  const imageStore = () =>
    makeStore({
      pages: [
        {
          id: 'page-1',
          fields: [
            { id: 'img', type: FieldType.IMAGE_CHOICE_FIELD, options: ['A', 'B', 'C'], multiple: true, grading: { mode: 'set', pointValue: 1, acceptedAnswers: ['A', 'B'], set: { scoring: 'all' } } },
            { id: 'sl', type: FieldType.SLIDER_FIELD, minValue: 10, maxValue: 50 },
          ],
        },
      ],
    });

  it('keeps one correct answer for a single-pick image choice added with several', () => {
    const store = makeStore();
    applyAIOp({ type: 'ADD_FIELD', pageId: 'page-1', insertAfterFieldId: null, fieldType: 'imageChoice', label: 'Pet', required: false, placeholder: null, options: ['Cat', 'Dog'], correctAnswers: ['Cat', 'Dog'] }, store as any);
    const data = (store.addField as jest.Mock).mock.calls[0][2];
    expect(data.grading.acceptedAnswers).toEqual(['Cat']);
  });

  it('keeps every correct answer when the image choice allows several', () => {
    const store = makeStore();
    applyAIOp({ type: 'ADD_FIELD', pageId: 'page-1', insertAfterFieldId: null, fieldType: 'imageChoice', label: 'Pet', required: false, placeholder: null, options: ['Cat', 'Dog'], multiple: true, correctAnswers: ['Cat', 'Dog'] }, store as any);
    expect((store.addField as jest.Mock).mock.calls[0][2].grading.acceptedAnswers).toEqual(['Cat', 'Dog']);
  });

  it('reduces the key to one answer when an update makes the field single-pick', () => {
    const store = imageStore();
    applyAIOp({ type: 'UPDATE_FIELDS', fieldIds: ['img'], updates: { multiple: false } }, store as any);
    expect((store.updateField as jest.Mock).mock.calls[0][2].grading.acceptedAnswers).toEqual(['A']);
  });

  it('does not add a slider whose max is not above its min', () => {
    const store = makeStore();
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    applyAIOp({ type: 'ADD_FIELD', pageId: 'page-1', insertAfterFieldId: null, fieldType: 'slider', label: 'S', required: false, placeholder: null, options: null, sliderMin: 20, sliderMax: 5 }, store as any);
    expect(store.addField).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('skips a slider update whose new max falls below the existing min', () => {
    const store = imageStore();
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    applyAIOp({ type: 'UPDATE_FIELDS', fieldIds: ['sl'], updates: { sliderMax: 5 } }, store as any);
    expect(store.updateField).not.toHaveBeenCalled();
    applyAIOp({ type: 'UPDATE_FIELDS', fieldIds: ['sl'], updates: { sliderMax: 90 } }, store as any);
    expect(store.updateField).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });
});

describe('relabelMatrixItems', () => {
  const existing = [
    { id: 'r1', label: 'Service' },
    { id: 'r2', label: 'Price' },
  ];

  it('does not let a new label steal the id of a retained label', () => {
    const next = relabelMatrixItems(existing, ['Speed', 'Service'], 'r');
    expect(next.find((r) => r.label === 'Service')?.id).toBe('r1');
    // Its own position's id is claimed, so it gets a fresh id rather than another row's
    expect(['r1', 'r2']).not.toContain(next.find((r) => r.label === 'Speed')?.id);
  });

  it('keeps ids across a pure reorder and a positional rename', () => {
    expect(relabelMatrixItems(existing, ['Price', 'Service'], 'r').map((r) => r.id)).toEqual(['r2', 'r1']);
    expect(relabelMatrixItems(existing, ['Service', 'Cost'], 'r').map((r) => r.id)).toEqual(['r1', 'r2']);
  });

  it('mints distinct fresh ids for extra items', () => {
    const ids = relabelMatrixItems(existing, ['Service', 'Price', 'A', 'B'], 'r').map((r) => r.id);
    expect(new Set(ids).size).toBe(4);
    expect(ids.slice(0, 2)).toEqual(['r1', 'r2']);
  });
});

describe('UPDATE_FIELDS on a matrix', () => {
  it('ignores an empty rows or columns list instead of saving an unanswerable matrix', () => {
    const updateField = jest.fn();
    const store = {
      pages: [{ id: 'p1', fields: [{ id: 'm1', type: FieldType.MATRIX_FIELD, label: 'Rate',
        rows: [{ id: 'r1', label: 'A' }], columns: [{ id: 'c1', label: 'x' }, { id: 'c2', label: 'y' }] }] }],
      updateField, setAIHighlightedFieldId: jest.fn(),
    };
    applyAIOp({ type: 'UPDATE_FIELDS', fieldIds: ['m1'], updates: { rows: [], columns: ['only'], label: 'New' } } as any, store as any);
    expect(updateField).toHaveBeenCalledWith('p1', 'm1', { label: 'New' });
  });
});

describe('PROPOSE_CREATE_AUTOMATION', () => {
  const op = {
    type: 'PROPOSE_CREATE_AUTOMATION',
    name: 'Newsletter alert',
    triggerType: 'form.submitted',
    triggerConfig: null,
    graph: { nodes: [{ id: 't', type: 'trigger' }], edges: [] },
    summary: { trigger: { kind: 'submission' }, combinator: 'all', conditions: [], wait: null, actions: [] },
    rationale: 'Asked for it',
  };

  it('queues the proposal without touching the form or the schema cache', () => {
    const store = makeStore();
    ((global as any).fetch as jest.Mock).mockClear();
    applyAIOp(op, store as any, 'form-1', 'call-auto-1');
    expect(store.addPendingAutomationProposal).toHaveBeenCalledWith({
      id: 'call-auto-1',
      name: 'Newsletter alert',
      triggerType: 'form.submitted',
      triggerConfig: null,
      graph: op.graph,
      summary: op.summary,
      rationale: 'Asked for it',
    });
    expect((global as any).fetch).not.toHaveBeenCalled();
  });

  it('drops a malformed proposal', () => {
    const store = makeStore();
    applyAIOp({ ...op, graph: { nodes: 'x' } }, store as any, 'form-1', 'c');
    applyAIOp({ ...op, triggerType: 'response.deleted' }, store as any, 'form-1', 'c');
    expect(store.addPendingAutomationProposal).not.toHaveBeenCalled();
  });
});
