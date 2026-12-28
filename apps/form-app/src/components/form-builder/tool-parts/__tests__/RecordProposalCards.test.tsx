import type React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import BrandKitProposalCard from '../BrandKitProposalCard';
import SettingsProposalCard, { describeSettingChange } from '../SettingsProposalCard';
import type { RecordProposal } from '../../../../store/types/store.types';

const mockMutate = jest.fn();
const mockTrack = jest.fn();
const mockToastSuccess = jest.fn();
const mockToastError = jest.fn();
let mockStore: Record<string, unknown> = {};

jest.mock('@apollo/client/react', () => ({ useMutation: () => [mockMutate] }));
jest.mock('../../../../graphql/brandKit', () => ({ SET_FORM_BRAND_KIT: 'SET_FORM_BRAND_KIT', GET_ORGANIZATION_BRAND_SETTINGS: 'GET_SETTINGS' }));
jest.mock('../../../../graphql/mutations', () => ({ UPDATE_FORM: 'UPDATE_FORM' }));
jest.mock('../../../../lib/aiProposalAnalytics', () => ({
  trackProposalResolved: (...args: unknown[]) => mockTrack(...args),
}));
jest.mock('../../../../store/useFormBuilderStore', () => ({ useFormBuilderStore: () => mockStore }));
jest.mock('../../../../hooks/useTranslation', () => ({
  useTranslation: () => ({
    t: (key: string, options?: { values?: Record<string, unknown> }) =>
      options?.values ? `${key} ${JSON.stringify(options.values)}` : key,
  }),
}));
jest.mock('@dculus/ui', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    Button: ({ children, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) =>
      React.createElement('button', props, children),
    toastSuccess: (...args: unknown[]) => mockToastSuccess(...args),
    toastError: (...args: unknown[]) => mockToastError(...args),
  };
});

const brandLink: RecordProposal = { id: 'b1', formId: 'form-1', kind: 'brandKit', kitId: 'kit-a', kitName: 'Acme', previousKitName: null, rationale: 'Match the brand' };
const brandDetach: RecordProposal = { id: 'b2', formId: 'form-1', kind: 'brandKit', kitId: null, kitName: null, previousKitName: 'Acme', rationale: '' };
const settingsChange: RecordProposal = {
  id: 's1',
  formId: 'form-1',
  kind: 'settings',
  settings: { submissionLimits: { maxResponses: { enabled: true, limit: 100 } }, saveProgress: { enabled: false } },
  changes: [
    { setting: 'maxResponses', value: 100 },
    { setting: 'saveProgress', value: false },
  ],
  rationale: 'Cap it',
};

const setStore = (pendingRecordProposals: RecordProposal[]) => {
  mockStore = { formId: 'form-1', pendingRecordProposals, resolveRecordProposal: jest.fn() };
};

beforeEach(() => {
  jest.clearAllMocks();
  mockMutate.mockResolvedValue({ data: {} });
});

describe('BrandKitProposalCard', () => {
  it('renders nothing without brand kit proposals', () => {
    setStore([settingsChange]);
    const { container } = render(<BrandKitProposalCard />);
    expect(container).toBeEmptyDOMElement();
  });

  it('applies a link through setFormBrandKit and tracks acceptance', async () => {
    setStore([brandLink]);
    render(<BrandKitProposalCard />);
    expect(screen.getByText(/brandKit.linkTitle/)).toHaveTextContent('Acme');
    fireEvent.click(screen.getByTestId('brand-kit-proposal-confirm-b1'));
    await waitFor(() => expect(mockStore.resolveRecordProposal).toHaveBeenCalledWith('b1'));
    expect(mockMutate).toHaveBeenCalledWith({ variables: { formId: 'form-1', kitId: 'kit-a' } });
    expect(mockTrack).toHaveBeenCalledWith('brand_kit', 'accepted', 1);
    expect(mockToastSuccess).toHaveBeenCalled();
  });

  it('detaches with kitId null', async () => {
    setStore([brandDetach]);
    render(<BrandKitProposalCard />);
    expect(screen.getByText(/brandKit.detachTitle/)).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('brand-kit-proposal-confirm-b2'));
    await waitFor(() => expect(mockMutate).toHaveBeenCalledWith({ variables: { formId: 'form-1', kitId: null } }));
  });

  it('keeps the proposal and shows the error when the server refuses (e.g. brand lock)', async () => {
    mockMutate.mockRejectedValueOnce(new Error('The organization brand is locked'));
    setStore([brandLink]);
    render(<BrandKitProposalCard />);
    fireEvent.click(screen.getByTestId('brand-kit-proposal-confirm-b1'));
    await waitFor(() => expect(mockToastError).toHaveBeenCalledWith('brandKit.failedTitle', 'The organization brand is locked'));
    expect(mockStore.resolveRecordProposal).not.toHaveBeenCalled();
    expect(mockTrack).not.toHaveBeenCalled();
  });

  it('dismisses without calling the server', () => {
    setStore([brandLink]);
    render(<BrandKitProposalCard />);
    fireEvent.click(screen.getByText('dismiss'));
    expect(mockMutate).not.toHaveBeenCalled();
    expect(mockStore.resolveRecordProposal).toHaveBeenCalledWith('b1');
    expect(mockTrack).toHaveBeenCalledWith('brand_kit', 'dismissed', 1);
  });
});

describe('SettingsProposalCard', () => {
  it('lists each change and applies them through updateForm', async () => {
    setStore([settingsChange, brandLink]);
    render(<SettingsProposalCard />);
    expect(screen.getByText(/settings.items.maxResponses.on/)).toHaveTextContent('100');
    expect(screen.getByText(/settings.items.saveProgress.off/)).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('settings-proposal-confirm-s1'));
    await waitFor(() => expect(mockStore.resolveRecordProposal).toHaveBeenCalledWith('s1'));
    expect(mockMutate).toHaveBeenCalledWith({ variables: { id: 'form-1', input: { settings: (settingsChange as any).settings } } });
    expect(mockTrack).toHaveBeenCalledWith('settings_change', 'accepted', 2);
  });

  it('dismisses and tracks it', () => {
    setStore([settingsChange]);
    render(<SettingsProposalCard />);
    fireEvent.click(screen.getByText('dismiss'));
    expect(mockMutate).not.toHaveBeenCalled();
    expect(mockTrack).toHaveBeenCalledWith('settings_change', 'dismissed', 2);
  });

  it('shows the server error and keeps the card', async () => {
    mockMutate.mockRejectedValueOnce(new Error('owner permissions required'));
    setStore([settingsChange]);
    render(<SettingsProposalCard />);
    fireEvent.click(screen.getByTestId('settings-proposal-confirm-s1'));
    await waitFor(() => expect(mockToastError).toHaveBeenCalledWith('settings.failedTitle', 'owner permissions required'));
    expect(mockStore.resolveRecordProposal).not.toHaveBeenCalled();
  });
});

describe('describeSettingChange', () => {
  const t = (key: string, options?: { values?: Record<string, unknown> }) =>
    options?.values ? `${key}:${Object.values(options.values).join(',')}` : key;

  it('describes limits, dates, switches and the pass mark', () => {
    expect(describeSettingChange({ setting: 'maxResponses', value: null }, t)).toBe('settings.items.maxResponses.off');
    expect(describeSettingChange({ setting: 'closeAt', value: null }, t)).toBe('settings.items.closeAt.off');
    expect(describeSettingChange({ setting: 'closeAt', value: '2030-01-31' }, t)).toMatch(/^settings.items.closeAt.on:/);
    expect(describeSettingChange({ setting: 'botProtection', value: true }, t)).toBe('settings.items.botProtection.on');
    expect(describeSettingChange({ setting: 'quizPassPercent', value: 70 }, t)).toBe('settings.items.quizPassPercent:70');
  });

  it('skips unknown settings and malformed values', () => {
    expect(describeSettingChange({ setting: 'embed', value: true }, t)).toBeNull();
    expect(describeSettingChange({ setting: 'botProtection', value: 'yes' }, t)).toBeNull();
    expect(describeSettingChange({ setting: 'openAt', value: 'not a date' }, t)).toBeNull();
  });
});
