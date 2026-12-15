import { buildOpLabel, type OpLabelTranslate } from '../useAIChat';
import en from '../../locales/en/aiEditDrawer.json';
import ta from '../../locales/ta/aiEditDrawer.json';

// useAIChat's runtime dependencies are ESM-only or need a browser; buildOpLabel uses none of them.
jest.mock('@ai-sdk/react', () => ({ useChat: jest.fn() }));
jest.mock('ai', () => ({ DefaultChatTransport: jest.fn() }));
jest.mock('@apollo/client/react', () => ({ useMutation: jest.fn(), useQuery: jest.fn() }));
jest.mock('@dculus/ui', () => ({ toastError: jest.fn() }));
jest.mock('@dculus/utils', () => ({ trackEvent: jest.fn() }));
jest.mock('../../store/useFormBuilderStore', () => ({ useFormBuilderStore: jest.fn() }));
jest.mock('../../graphql/aiChat', () => ({}));
jest.mock('../../lib/applyAIOp', () => ({ applyAIOp: jest.fn() }));
jest.mock('../../lib/config', () => ({ getApiBaseUrl: () => '', isCardFormsEnabled: () => false }));
jest.mock('../useYjsUndoManager', () => ({ useYjsUndoManager: jest.fn() }));
jest.mock('../../lib/aiAgentTypes', () => ({ MUTATION_TOOL_NAMES: [], PROPOSAL_TOOL_NAMES: [] }));

/** Minimal stand-in for useTranslation('aiEditDrawer').t over one locale file; unknown keys come back as the key. */
function translatorFor(messages: Record<string, unknown>): OpLabelTranslate {
  return (key, options) => {
    const found = key.split('.').reduce<unknown>(
      (node, part) => (node && typeof node === 'object' ? (node as Record<string, unknown>)[part] : undefined),
      messages
    );
    if (typeof found !== 'string') return key;
    return Object.entries(options?.values ?? {}).reduce(
      (text, [token, value]) => text.replace(new RegExp(`{{\\s*${token}\\s*}}`, 'g'), String(value)),
      found
    );
  };
}

const OPS: Record<string, unknown>[] = [
  { type: 'ADD_FIELD', label: 'Email' },
  { type: 'ADD_FIELD' },
  { type: 'UPDATE_FIELDS', fieldIds: ['a'] },
  { type: 'UPDATE_FIELDS', fieldIds: ['a', 'b', 'c'] },
  { type: 'UPDATE_FIELDS_BATCH', items: [{}, {}] },
  { type: 'REMOVE_FIELDS', fieldIds: ['a'] },
  { type: 'REMOVE_FIELDS', fieldIds: ['a', 'b'] },
  { type: 'RELOCATE_FIELD', mode: 'copy' },
  { type: 'RELOCATE_FIELD', mode: 'move' },
  { type: 'REORDER', scope: 'pages' },
  { type: 'REORDER', scope: 'fields' },
  { type: 'UPDATE_LAYOUT' },
  { type: 'RENAME_PAGE', newTitle: 'Payment' },
  { type: 'RENAME_PAGE' },
  { type: 'ADD_PAGE', title: 'Payment' },
  { type: 'ADD_PAGE' },
  { type: 'REMOVE_PAGE' },
  { type: 'SOMETHING_NEW' },
];

describe('buildOpLabel', () => {
  const tEn = translatorFor(en);
  const tTa = translatorFor(ta);

  it('builds the English chip labels', () => {
    expect(OPS.map((op) => buildOpLabel(op, tEn))).toEqual([
      'Added "Email"',
      'Added field',
      'Updated field',
      'Updated 3 fields',
      'Updated 2 fields',
      'Removed field',
      'Removed 2 fields',
      'Copied field',
      'Moved field',
      'Reordered pages',
      'Reordered fields',
      'Updated layout',
      'Renamed page "Payment"',
      'Renamed page',
      'Added page "Payment"',
      'Added page',
      'Removed page',
      'Changed form',
    ]);
  });

  it('has a Tamil label for every operation', () => {
    for (const op of OPS) {
      const label = buildOpLabel(op, tTa);
      expect(label).not.toMatch(/^opLabel\./);
      expect(label).toMatch(/[஀-௿]/);
    }
    expect(buildOpLabel({ type: 'UPDATE_FIELDS', fieldIds: ['a', 'b', 'c'] }, tTa)).toContain('3');
    expect(buildOpLabel({ type: 'ADD_FIELD', label: 'Email' }, tTa)).toContain('"Email"');
  });

  it('uses the same opLabel keys in English and Tamil', () => {
    expect(Object.keys(ta.opLabel).sort()).toEqual(Object.keys(en.opLabel).sort());
  });
});
