import type React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import ValidationSuggestionCard from '../ValidationSuggestionCard';
import type { ValidationSuggestion } from '../../../../store/types/store.types';

const mockTrackEvent = jest.fn();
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
jest.mock('@dculus/ui', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    Button: ({ children, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) =>
      React.createElement('button', props, children),
  };
});

const suggestions = [
  { formId: 'form-1', fieldId: 'f1', fieldLabel: 'Name', fieldType: 'text', validation: { maxLength: 80 } },
  { formId: 'form-1', fieldId: 'f2', fieldLabel: 'Age', fieldType: 'number', min: 0, max: 120 },
] as unknown as ValidationSuggestion[];

function setup() {
  mockStore = {
    formId: 'form-1',
    pages: [{ id: 'p1', fields: [{ id: 'f1' }, { id: 'f2' }] }],
    pendingValidationSuggestions: suggestions,
    acceptValidationSuggestion: jest.fn((id: string) => suggestions.find((s) => s.fieldId === id) ?? null),
    dismissValidationSuggestion: jest.fn(),
    updateField: jest.fn(),
  };
  render(<ValidationSuggestionCard />);
}

describe('ValidationSuggestionCard proposal tracking', () => {
  beforeEach(() => mockTrackEvent.mockClear());

  it('tracks one accepted suggestion', () => {
    setup();
    fireEvent.click(screen.getAllByText('validation.accept')[0]);
    expect(mockStore.updateField).toHaveBeenCalledTimes(1);
    expect(mockTrackEvent).toHaveBeenCalledTimes(1);
    expect(mockTrackEvent).toHaveBeenCalledWith('ai_proposal_resolved', {
      proposal_type: 'validation',
      outcome: 'accepted',
      item_count: 1,
    });
  });

  it('tracks a skipped suggestion as dismissed', () => {
    setup();
    fireEvent.click(screen.getAllByText('validation.skip')[1]);
    expect(mockStore.dismissValidationSuggestion).toHaveBeenCalledWith('f2');
    expect(mockTrackEvent).toHaveBeenCalledWith('ai_proposal_resolved', {
      proposal_type: 'validation',
      outcome: 'dismissed',
      item_count: 1,
    });
  });

  it('tracks accept-all as one event with the suggestion count', () => {
    setup();
    fireEvent.click(screen.getByText('validation.acceptAll'));
    expect(mockStore.updateField).toHaveBeenCalledTimes(2);
    expect(mockTrackEvent).toHaveBeenCalledTimes(1);
    expect(mockTrackEvent).toHaveBeenCalledWith('ai_proposal_resolved', {
      proposal_type: 'validation',
      outcome: 'accepted',
      item_count: 2,
    });
  });
});
