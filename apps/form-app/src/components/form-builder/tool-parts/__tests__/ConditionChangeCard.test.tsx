import type React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import ConditionChangeCard from '../ConditionChangeCard';
import type { ConditionChangeProposal } from '../../../../store/types/store.types';

const mockTrackEvent = jest.fn();
const mockToastError = jest.fn();
let mockStore: Record<string, unknown> = {};

jest.mock('@dculus/utils', () => ({
  ...jest.requireActual('@dculus/utils'),
  trackEvent: (...args: unknown[]) => mockTrackEvent(...args),
}));
jest.mock('../../../../store/useFormBuilderStore', () => ({
  useFormBuilderStore: () => mockStore,
}));
jest.mock('../../../../hooks/useTranslation', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
jest.mock('../../../../lib/config', () => ({ getApiBaseUrl: () => 'http://api.test' }));
// The rule sentence has its own tests; here it only needs to name the rule
jest.mock('../../conditions/ruleSentence', () => ({
  buildRuleSentence: (rule: { id: string }) => `sentence:${rule.id}`,
}));
jest.mock('../../conditions/logicVisuals', () => ({ buildLogicIndex: () => ({}) }));
jest.mock('@dculus/ui', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    Button: ({ children, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) =>
      React.createElement('button', props, children),
    toastError: (...args: unknown[]) => mockToastError(...args),
  };
});

(global as any).fetch = jest.fn(() => Promise.resolve({ ok: true }));

const existing = {
  id: 'r1',
  enabled: true,
  combinator: 'all' as const,
  terms: [{ fieldId: 'f1', operator: 'isFilled' as const }],
  actions: [{ type: 'showField' as const, fieldIds: ['f2'] }],
};

function setup(proposals: ConditionChangeProposal[], overrides: Record<string, unknown> = {}) {
  mockStore = {
    formId: 'form-1',
    pages: [],
    isConnected: true,
    conditions: [existing],
    pendingConditionChanges: proposals,
    acceptConditionChange: jest.fn(),
    dismissConditionChange: jest.fn(),
    setConditionEnabled: jest.fn(() => true),
    removeCondition: jest.fn(() => true),
    updateCondition: jest.fn(() => true),
    ...overrides,
  };
  render(<ConditionChangeCard />);
}

describe('ConditionChangeCard', () => {
  beforeEach(() => {
    mockTrackEvent.mockClear();
    mockToastError.mockClear();
    ((global as any).fetch as jest.Mock).mockClear();
  });

  it('renders nothing without pending changes', () => {
    setup([]);
    expect(screen.queryByTestId('condition-change-card')).toBeNull();
  });

  it('disables a rule on confirm, tracks it and refreshes the AI schema', () => {
    setup([{ id: 'p1', formId: 'form-1', action: 'disable', ruleId: 'r1', rationale: 'Asked to' }]);
    expect(screen.getByText('conditionChange.disableTitle')).toBeTruthy();
    expect(screen.getByText('sentence:r1')).toBeTruthy();
    fireEvent.click(screen.getByTestId('condition-change-confirm-p1'));
    expect(mockStore.setConditionEnabled).toHaveBeenCalledWith('r1', false);
    expect(mockStore.acceptConditionChange).toHaveBeenCalledWith('p1');
    expect(mockTrackEvent).toHaveBeenCalledWith('ai_proposal_resolved', {
      proposal_type: 'condition_change',
      outcome: 'accepted',
      item_count: 1,
    });
    expect((global as any).fetch).toHaveBeenCalledWith('http://api.test/api/ai/invalidate-schema', expect.anything());
  });

  it('enables and deletes through the conditions slice', () => {
    setup([
      { id: 'p1', formId: 'form-1', action: 'enable', ruleId: 'r1', rationale: '' },
      { id: 'p2', formId: 'form-1', action: 'delete', ruleId: 'r1', rationale: '' },
    ]);
    fireEvent.click(screen.getByTestId('condition-change-confirm-p1'));
    fireEvent.click(screen.getByTestId('condition-change-confirm-p2'));
    expect(mockStore.setConditionEnabled).toHaveBeenCalledWith('r1', true);
    expect(mockStore.removeCondition).toHaveBeenCalledWith('r1');
  });

  it('shows the current and replacement rule, and replaces in place', () => {
    const replacement = { ...existing, id: 'r1', terms: [{ fieldId: 'f1', operator: 'isEmpty' as const }] };
    setup([{ id: 'p1', formId: 'form-1', action: 'replace', ruleId: 'r1', rule: replacement, rationale: 'Fix' }]);
    expect(screen.getByText('conditionChange.before')).toBeTruthy();
    expect(screen.getByText('conditionChange.after')).toBeTruthy();
    fireEvent.click(screen.getByTestId('condition-change-confirm-p1'));
    expect(mockStore.updateCondition).toHaveBeenCalledWith('r1', replacement);
  });

  it('keeps the proposal and warns when collaboration could not write the change', () => {
    setup([{ id: 'p1', formId: 'form-1', action: 'delete', ruleId: 'r1', rationale: '' }], { removeCondition: jest.fn(() => false) });
    fireEvent.click(screen.getByTestId('condition-change-confirm-p1'));
    expect(mockToastError).toHaveBeenCalledWith('conditionChange.failedTitle', 'conditionChange.failedOffline');
    expect(mockStore.acceptConditionChange).not.toHaveBeenCalled();
    expect(mockTrackEvent).not.toHaveBeenCalled();
  });

  it('cannot confirm a change to a rule that no longer exists, but can dismiss it', () => {
    setup([{ id: 'p1', formId: 'form-1', action: 'delete', ruleId: 'gone', rationale: '' }]);
    expect(screen.getByTestId('condition-change-missing-p1')).toBeTruthy();
    expect((screen.getByTestId('condition-change-confirm-p1') as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByText('conditionChange.dismiss'));
    expect(mockStore.dismissConditionChange).toHaveBeenCalledWith('p1');
    expect(mockTrackEvent).toHaveBeenCalledWith('ai_proposal_resolved', {
      proposal_type: 'condition_change',
      outcome: 'dismissed',
      item_count: 1,
    });
  });

  it('disables confirm while offline', () => {
    setup([{ id: 'p1', formId: 'form-1', action: 'disable', ruleId: 'r1', rationale: '' }], { isConnected: false });
    expect((screen.getByTestId('condition-change-confirm-p1') as HTMLButtonElement).disabled).toBe(true);
  });
});
