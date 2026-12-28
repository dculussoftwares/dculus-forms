import type React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import DestructiveActionCard from '../DestructiveActionCard';
import type { DestructiveAction } from '../../../../store/types/store.types';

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
jest.mock('../../../../lib/config', () => ({ getApiBaseUrl: () => 'http://api.test' }));
jest.mock('@dculus/ui', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    Button: ({ children, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) =>
      React.createElement('button', props, children),
  };
});

(global as any).fetch = jest.fn(() => Promise.resolve({ ok: true }));

const deleteFields: DestructiveAction = {
  id: 'a1',
  formId: 'form-1',
  kind: 'delete-fields',
  fields: [
    { fieldId: 'f1', label: 'Secret label one', responseCount: 3 },
    { fieldId: 'f2', label: 'Secret label two', responseCount: 0 },
  ],
} as DestructiveAction;

const deletePage: DestructiveAction = {
  id: 'a2',
  formId: 'form-1',
  kind: 'delete-page',
  pageId: 'p2',
  pageTitle: 'Page two',
  fieldCount: 4,
  responseCount: 1,
} as DestructiveAction;

const convert: DestructiveAction = {
  id: 'a3',
  formId: 'form-1',
  kind: 'convert',
  fieldId: 'f1',
  label: 'Age',
  currentType: 'text',
  newFieldType: 'number',
  responseCount: 2,
} as DestructiveAction;

function setup(actions: DestructiveAction[]) {
  mockStore = {
    formId: 'form-1',
    pages: [
      { id: 'p1', fields: [{ id: 'f1' }, { id: 'f2' }] },
      { id: 'p2', fields: [] },
    ],
    pendingDestructiveActions: actions,
    acceptDestructiveAction: jest.fn((id: string) => actions.find((a) => a.id === id) ?? null),
    dismissDestructiveAction: jest.fn(),
    removeField: jest.fn(),
    removePage: jest.fn(),
    convertFieldType: jest.fn(),
  };
  render(<DestructiveActionCard />);
}

describe('DestructiveActionCard proposal tracking', () => {
  beforeEach(() => mockTrackEvent.mockClear());

  it('tracks an accepted field deletion with the number of fields and no content', () => {
    setup([deleteFields]);
    fireEvent.click(screen.getByText('destructive.confirm'));
    expect(mockStore.removeField).toHaveBeenCalledTimes(2);
    expect(mockTrackEvent).toHaveBeenCalledTimes(1);
    expect(mockTrackEvent).toHaveBeenCalledWith('ai_proposal_resolved', {
      proposal_type: 'delete_fields',
      outcome: 'accepted',
      item_count: 2,
    });
  });

  it('tracks a dismissed page deletion', () => {
    setup([deletePage]);
    fireEvent.click(screen.getByText('destructive.cancel'));
    expect(mockStore.dismissDestructiveAction).toHaveBeenCalledWith('a2');
    expect(mockTrackEvent).toHaveBeenCalledWith('ai_proposal_resolved', {
      proposal_type: 'delete_page',
      outcome: 'dismissed',
      item_count: 1,
    });
  });

  it('tracks an accepted field type change', () => {
    setup([convert]);
    fireEvent.click(screen.getByText('destructive.confirm'));
    expect(mockTrackEvent).toHaveBeenCalledWith('ai_proposal_resolved', {
      proposal_type: 'field_type_change',
      outcome: 'accepted',
      item_count: 1,
    });
  });

  it('does not track when the proposal was already resolved', () => {
    setup([deleteFields]);
    (mockStore.acceptDestructiveAction as jest.Mock).mockReturnValue(null);
    fireEvent.click(screen.getByText('destructive.confirm'));
    expect(mockTrackEvent).not.toHaveBeenCalled();
  });

  it('does not track on render', () => {
    setup([deleteFields, deletePage]);
    expect(mockTrackEvent).not.toHaveBeenCalled();
  });
});

describe('DestructiveActionCard layout blocks', () => {
  it('names a grid and a rich text block instead of quoting a label', () => {
    setup([
      {
        id: 'a4',
  formId: 'form-1',
        kind: 'delete-fields',
        fields: [
          { fieldId: 'g1', label: 'g1', responseCount: 0, kind: 'grid', columns: 2 },
          { fieldId: 'f1', label: 'Inside the grid', responseCount: 1 },
          { fieldId: 'f2', label: 'Welcome', responseCount: 0, kind: 'richtext' },
        ],
      } as DestructiveAction,
    ]);
    expect(screen.getByText(/destructive\.gridBlock/)).toBeTruthy();
    expect(screen.getByText(/destructive\.richTextBlock/)).toBeTruthy();
    expect(screen.getByText(/Inside the grid/)).toBeTruthy();
    expect(screen.queryByText(/"g1"/)).toBeNull();
  });
});
