import type React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import DestructiveActionCard from '../DestructiveActionCard';
import type { CardResult, DestructiveOp } from '../../../../lib/aiAgentTypes';

const mockTrack = jest.fn();
const mockToastError = jest.fn();
let mockStore: any = {};

jest.mock('../../../../lib/aiProposalAnalytics', () => ({ trackProposalResolved: (...args: unknown[]) => mockTrack(...args) }));
jest.mock('../../../../store/useFormBuilderStore', () => ({ useFormBuilderStore: () => mockStore }));
jest.mock('../../../../hooks/useTranslation', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('../../../../lib/aiChatApi', () => ({ invalidateAISchema: jest.fn() }));
jest.mock('../../../../lib/config', () => ({ getApiBaseUrl: () => '', isCardFormsEnabled: () => true, isGridLayoutEnabled: () => true }));
jest.mock('@dculus/ui', () => ({
  Button: ({ children, onClick, disabled, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
    <button onClick={onClick} disabled={disabled} data-testid={(props as Record<string, string>)['data-testid']}>{children}</button>
  ),
  toastError: (...args: unknown[]) => mockToastError(...args),
}));

const rule = { id: 'r1', enabled: true, combinator: 'all', terms: [{ fieldId: 'f1', operator: 'isFilled' }], actions: [{ type: 'showField', fieldIds: ['f2'] }] };
const deleteFields: DestructiveOp = {
  type: 'PROPOSE_DELETE_FIELDS',
  fields: [{ fieldId: 'f1', label: 'One', responseCount: 3 }, { fieldId: 'f2', label: 'Two', responseCount: 0 }],
};
const deletePage: DestructiveOp = { type: 'PROPOSE_DELETE_PAGE', pageId: 'p2', pageTitle: 'Two', fieldCount: 1, fieldIds: ['x1'], responseCount: 1 };
const convert: DestructiveOp = { type: 'PROPOSE_FIELD_TYPE_CHANGE', fieldId: 'f1', label: 'One', currentType: 'text', newFieldType: 'number', responseCount: 2 };
const deleteRule: DestructiveOp = { type: 'PROPOSE_DELETE_CONDITION_RULE', ruleId: 'r1', ruleSummary: 'If One' };

function setup(op: DestructiveOp, { store = {}, result, disabled }: { store?: object; result?: CardResult; disabled?: boolean } = {}) {
  mockStore = {
    formId: 'form-1',
    isConnected: true,
    conditions: [rule],
    pages: [{ id: 'p1', fields: [{ id: 'f1', type: 'text_input_field', label: 'One' }, { id: 'f2', type: 'text_input_field', label: 'Two' }] }, { id: 'p2', fields: [] }],
    removeField: jest.fn(),
    removePage: jest.fn(),
    convertFieldType: jest.fn(),
    removeCondition: jest.fn(() => true),
    ...store,
  };
  const onResult = jest.fn();
  render(<DestructiveActionCard op={op} result={result} onResult={onResult} disabled={disabled} />);
  return onResult;
}
const confirm = () => fireEvent.click(screen.getByTestId('ai-card-confirm'));

describe('DestructiveActionCard', () => {
  beforeEach(() => jest.clearAllMocks());

  it.each<[string, DestructiveOp, string, unknown[], string, number]>([
    ['a page', deletePage, 'removePage', ['p2'], 'delete_page', 1],
    ['a type change', convert, 'convertFieldType', ['p1', 'f1', 'number_field'], 'field_type_change', 1],
    ['a rule', deleteRule, 'removeCondition', ['r1'], 'condition_change', 1],
    ['fields', deleteFields, 'removeField', ['p1', 'f2'], 'delete_fields', 2],
  ])('changes nothing until %s is confirmed, then applies and tracks it', (_name, op, action, args, metric, count) => {
    const onResult = setup(op);
    expect(mockStore[action]).not.toHaveBeenCalled();
    expect(mockTrack).not.toHaveBeenCalled();
    confirm();
    expect(mockStore[action]).toHaveBeenLastCalledWith(...args);
    expect(mockTrack).toHaveBeenCalledWith(metric, 'accepted', count);
    expect(onResult).toHaveBeenCalledWith('applied');
  });

  it('keeps everything when the user cancels', () => {
    const onResult = setup(deleteFields);
    fireEvent.click(screen.getByText('destructive.cancel'));
    expect(mockStore.removeField).not.toHaveBeenCalled();
    expect(mockTrack).toHaveBeenCalledWith('delete_fields', 'dismissed', 2);
    expect(onResult).toHaveBeenCalledWith('dismissed');
  });

  it.each([
    ['the builder is offline', deleteFields, { isConnected: false }],
    ['it is the only page', { ...deletePage, pageId: 'p2' }, { pages: [{ id: 'p2', fields: [] }] }],
    ['the rule could not be written', deleteRule, { removeCondition: jest.fn(() => false) }],
  ] as Array<[string, DestructiveOp, object]>)('says so and stays open when %s', (_name, op, store) => {
    const onResult = setup(op, { store });
    confirm();
    expect(mockToastError).toHaveBeenCalled();
    expect(onResult).not.toHaveBeenCalled();
  });

  it('cannot be confirmed when decided, when its target is gone, or while the AI still works', () => {
    setup(deleteFields, { result: { outcome: 'applied' } });
    expect(screen.queryByTestId('ai-card-confirm')).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('card.done');
    setup(deleteRule, { store: { conditions: [] } });
    expect(screen.queryByTestId('ai-card-confirm')).not.toBeInTheDocument();
    expect(screen.getByText('card.gone')).toBeInTheDocument();
    setup(deletePage, { disabled: true });
    expect(screen.getByTestId('ai-card-confirm')).toBeDisabled();
  });

  it.each([
    ['the page', deletePage, [{ id: 'p1', fields: [] }, { id: 'p2', fields: [{ id: 'x1' }, { id: 'back-by-undo' }] }]],
    ['the grid', { type: 'PROPOSE_DELETE_FIELDS', fields: [{ fieldId: 'g1', label: 'g1', responseCount: 0, kind: 'grid' }] },
      [{ id: 'p1', fields: [{ id: 'g1' }, { id: 'new', gridId: 'g1' }] }]],
  ] as Array<[string, DestructiveOp, unknown[]]>)('does not delete questions that got into %s after the suggestion', (_name, op, pages) => {
    const onResult = setup(op, { store: { pages } });
    expect(screen.queryByTestId('ai-card-confirm')).not.toBeInTheDocument();
    expect(screen.getByText('destructive.outdated')).toBeInTheDocument();
    fireEvent.click(screen.getByText('destructive.cancel'));
    expect(onResult).toHaveBeenCalledWith('dismissed');
  });

  it('names a grid and a rich text block instead of quoting a label', () => {
    setup({
      type: 'PROPOSE_DELETE_FIELDS',
      fields: [
        { fieldId: 'g1', label: 'g1', responseCount: 0, kind: 'grid', columns: 2 },
        { fieldId: 'f1', label: 'Inside the grid', responseCount: 1 },
        { fieldId: 'f2', label: 'Welcome', responseCount: 0, kind: 'richtext' },
      ],
    });
    expect(screen.getByText(/destructive\.gridBlock/)).toBeInTheDocument();
    expect(screen.getByText(/destructive\.richTextBlock/)).toBeInTheDocument();
    expect(screen.getByText('Inside the grid')).toBeInTheDocument();
    expect(screen.queryByText('g1')).not.toBeInTheDocument();
  });
});
