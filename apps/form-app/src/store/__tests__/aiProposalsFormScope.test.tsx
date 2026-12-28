import type React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { create } from 'zustand';
import { applyAIOp } from '../../lib/applyAIOp';
import { createAISlice } from '../slices/aiSlice';
import AutomationProposalCard from '../../components/form-builder/tool-parts/AutomationProposalCard';
import BrandKitProposalCard from '../../components/form-builder/tool-parts/BrandKitProposalCard';
import ConditionChangeCard from '../../components/form-builder/tool-parts/ConditionChangeCard';
import DestructiveActionCard from '../../components/form-builder/tool-parts/DestructiveActionCard';
import SettingsProposalCard from '../../components/form-builder/tool-parts/SettingsProposalCard';
import ValidationSuggestionCard from '../../components/form-builder/tool-parts/ValidationSuggestionCard';
import { ConditionsTab } from '../../components/form-builder/conditions/ConditionsTab';

jest.unmock('zustand'); // setupTests.ts mocks it globally

// The real queueing (applyAIOp), store slice and cards. Form B is a duplicate of form A, so both
// have the same page, field and rule ids: only the form id tells their proposals apart.
const mockStore = create<any>()((set, get) => ({
  ...createAISlice(set, get),
  formId: 'form-a',
  isConnected: true,
  layout: {},
  pages: [
    { id: 'p1', title: 'One', fields: [{ id: 'f1', type: 'text_input_field', label: 'Name' }] },
    { id: 'p2', title: 'Two', fields: [] },
  ],
  conditions: [],
  updateField: jest.fn(),
}));
const initialState = mockStore.getState();

jest.mock('../useFormBuilderStore', () => ({
  useFormBuilderStore: (selector?: (state: unknown) => unknown) => (selector ? mockStore(selector) : mockStore()),
}));
jest.mock('../../lib/config', () => ({ getApiBaseUrl: () => 'http://api.test', isCardFormsEnabled: () => true }));
jest.mock('../../hooks/useTranslation', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('@/hooks', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('../../hooks/useFormPermissions', () => ({ useFormPermissions: () => ({ canEditFields: () => true }) }));
jest.mock('../../hooks/useLogicHealth', () => ({ useLogicHealth: () => ({ ruleIdsWithIssues: new Set(), circularRuleIds: new Set(), disabledCount: 0 }) }));
jest.mock('../../lib/aiProposalAnalytics', () => ({ trackProposalResolved: jest.fn() }));
jest.mock('@apollo/client', () => ({ gql: () => ({}) }));
jest.mock('@apollo/client/react', () => ({ useMutation: () => [jest.fn()] }));
jest.mock('react-router', () => ({
  useNavigate: () => jest.fn(),
  useParams: () => ({ formId: 'form-a' }),
  useSearchParams: () => [new URLSearchParams(), jest.fn()],
}));
jest.mock('../../components/form-builder/conditions/ConditionRuleCard', () => ({ ConditionRuleCard: () => null }));
jest.mock('../../components/form-builder/conditions/RuleInspector', () => ({ RuleInspector: () => null }));
jest.mock('../../components/form-builder/conditions/LogicRail', () => ({ LogicRail: () => null }));
jest.mock('../../components/form-builder/conditions/LogicHealthPanel', () => ({ LogicHealthPanel: () => null }));
jest.mock('../../components/form-builder/conditions/LogicSimulator', () => ({ LogicSimulator: () => null }));
jest.mock('../../components/form-builder/conditions/RecipeGallery', () => ({ RecipeGallery: () => null }));
jest.mock('../../components/form-builder/ConfirmationDialog', () => ({ ConfirmationDialog: () => null }));
jest.mock('@dculus/ui', () => {
  const Pass = ({ children }: { children?: React.ReactNode }) => <div>{children}</div>;
  return {
    Button: ({ children, onClick }: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
      <button onClick={onClick}>{children}</button>
    ),
    Input: () => null,
    ScrollArea: Pass,
    Dialog: () => null,
    toastError: jest.fn(),
    toastSuccess: jest.fn(),
  };
});

const rule = {
  id: 'r1', enabled: true, combinator: 'all',
  terms: [{ fieldId: 'f1', operator: 'isFilled' }],
  actions: [{ type: 'showField', fieldIds: ['f1'] }],
};
const summary = { trigger: { kind: 'submission' }, combinator: 'all', conditions: [], wait: null, actions: [] };

const CASES: Array<[string, Record<string, unknown>, string, React.FC<{ formId: string }>]> = [
  ['validation suggestions', { type: 'PROPOSE_VALIDATION', suggestions: [{ fieldId: 'f1', fieldLabel: 'Name', fieldType: 'text', required: true }] }, 'validation.title', () => <ValidationSuggestionCard />],
  ['field deletion', { type: 'PROPOSE_DELETE_FIELDS', fields: [{ fieldId: 'f1', label: 'Name', responseCount: 0 }] }, '⚠ destructive.title', () => <DestructiveActionCard />],
  ['page deletion', { type: 'PROPOSE_DELETE_PAGE', pageId: 'p2', pageTitle: 'Two' }, '⚠ destructive.title', () => <DestructiveActionCard />],
  ['field type change', { type: 'PROPOSE_FIELD_TYPE_CHANGE', fieldId: 'f1', label: 'Name', newFieldType: 'email' }, '⚠ destructive.title', () => <DestructiveActionCard />],
  ['condition change', { type: 'PROPOSE_CONDITION_CHANGE', action: 'delete', ruleId: 'r1' }, 'conditionChange.title', () => <ConditionChangeCard />],
  ['condition rule', { type: 'PROPOSE_CONDITION_RULE', rule }, 'ai.suggestionTitle', () => <ConditionsTab />],
  ['brand kit', { type: 'PROPOSE_APPLY_BRAND_KIT', kitId: 'k1', kitName: 'Acme' }, 'brandKit.cardTitle', () => <BrandKitProposalCard />],
  ['form settings', { type: 'PROPOSE_SETTINGS_CHANGE', settings: { a: 1 }, changes: [{ setting: 'maxResponses', value: 1 }] }, 'settings.cardTitle', () => <SettingsProposalCard />],
  ['automation', { type: 'PROPOSE_CREATE_AUTOMATION', name: 'Alert', triggerType: 'form.submitted', graph: { nodes: [], edges: [] }, summary }, 'createTitle', ({ formId }) => <AutomationProposalCard formId={formId} />],
];

beforeEach(() => mockStore.setState(initialState, true));

describe('AI proposals stay with the form they were made for', () => {
  it.each(CASES)('%s: hidden while another form is open, back when its own form is', (_name, op, text, Card) => {
    applyAIOp(op, mockStore.getState(), 'form-a', 'call-1');

    act(() => mockStore.setState({ formId: 'form-b' }));
    const { rerender } = render(<Card formId="form-b" />);
    expect(screen.queryByText(text)).not.toBeInTheDocument();

    act(() => mockStore.setState({ formId: 'form-a' }));
    rerender(<Card formId="form-a" />);
    expect(screen.getByText(text)).toBeInTheDocument();
  });

  it('hides everything while no form is loaded', () => {
    applyAIOp({ type: 'PROPOSE_APPLY_BRAND_KIT', kitId: 'k1' }, mockStore.getState(), undefined, 'call-1');
    mockStore.setState({ formId: null });
    const { container } = render(<BrandKitProposalCard />);
    expect(container).toBeEmptyDOMElement();
  });

  it('accepts only the open form\'s validation suggestion when a duplicate has one for the same field', () => {
    const suggest = (formId: string, maxLength: number) =>
      applyAIOp(
        { type: 'PROPOSE_VALIDATION', suggestions: [{ fieldId: 'f1', fieldLabel: 'Name', fieldType: 'text', validation: { maxLength } }] },
        mockStore.getState(),
        formId
      );
    suggest('form-a', 10);
    suggest('form-b', 20);

    mockStore.setState({ formId: 'form-b' });
    render(<ValidationSuggestionCard />);
    fireEvent.click(screen.getByText('validation.accept'));

    expect(mockStore.getState().updateField).toHaveBeenCalledWith('p1', 'f1', { validation: { maxLength: 20 } });
    expect(mockStore.getState().pendingValidationSuggestions).toEqual([
      expect.objectContaining({ formId: 'form-a', validation: { maxLength: 10 } }),
    ]);
  });
});
