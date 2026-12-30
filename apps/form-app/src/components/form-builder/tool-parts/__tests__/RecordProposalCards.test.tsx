import type React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import BrandKitProposalCard from '../BrandKitProposalCard';
import SettingsProposalCard, { describeSettingChange } from '../SettingsProposalCard';
import type { BrandKitOp, SettingsOp } from '../../../../lib/aiAgentTypes';

const mockMutate = jest.fn();
const mockQuery = jest.fn();
const mockTrack = jest.fn();
const mockToastError = jest.fn();

jest.mock('@apollo/client/react', () => ({ useMutation: () => [mockMutate, { loading: false }], useApolloClient: () => ({ query: mockQuery }) }));
jest.mock('../../../../graphql/brandKit', () => ({ SET_FORM_BRAND_KIT: 'SET_FORM_BRAND_KIT', GET_ORGANIZATION_BRAND_SETTINGS: 'GET_SETTINGS' }));
jest.mock('../../../../graphql/queries', () => ({ GET_FORM_SETTINGS_TO_MERGE: 'SETTINGS' }));
jest.mock('../../../../graphql/mutations', () => ({ UPDATE_FORM: 'UPDATE_FORM' }));
jest.mock('../../../../lib/aiProposalAnalytics', () => ({
  trackProposalResolved: (...args: unknown[]) => mockTrack(...args),
}));
jest.mock('../../../../store/useFormBuilderStore', () => ({
  useFormBuilderStore: (selector: (state: unknown) => unknown) => selector({ formId: 'form-1' }),
}));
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
    toastError: (...args: unknown[]) => mockToastError(...args),
  };
});

const link: BrandKitOp = { type: 'PROPOSE_APPLY_BRAND_KIT', kitId: 'kit-a', kitName: 'Acme', previousKitName: null };
const detach: BrandKitOp = { type: 'PROPOSE_APPLY_BRAND_KIT', kitId: null, kitName: null, previousKitName: 'Acme' };
const settings: SettingsOp = {
  type: 'PROPOSE_SETTINGS_CHANGE',
  settings: { submissionLimits: { maxResponses: { enabled: true, limit: 100 } }, saveProgress: { enabled: false } },
  changes: [{ setting: 'maxResponses', value: 100 }, { setting: 'saveProgress', value: false }],
};
const onResult = jest.fn();
const confirm = () => fireEvent.click(screen.getByTestId('ai-card-confirm'));

beforeEach(() => {
  jest.clearAllMocks();
  mockMutate.mockResolvedValue({ data: {} });
  mockQuery.mockResolvedValue({ data: { form: { settings: null } } });
});

describe('BrandKitProposalCard', () => {
  it.each([
    ['links', link, 'brandKit.linkTitle', 'kit-a'],
    ['detaches', detach, 'brandKit.detachTitle', null],
  ])('%s through setFormBrandKit once confirmed', async (_name, op, title, kitId) => {
    render(<BrandKitProposalCard op={op} onResult={onResult} />);
    expect(screen.getByText(new RegExp(title))).toHaveTextContent('Acme');
    expect(mockMutate).not.toHaveBeenCalled();
    confirm();
    await waitFor(() => expect(onResult).toHaveBeenCalledWith('applied'));
    expect(mockMutate).toHaveBeenCalledWith({ variables: { formId: 'form-1', kitId } });
    expect(mockTrack).toHaveBeenCalledWith('brand_kit', 'accepted', 1);
  });

  it('stays open and shows the error when the server refuses (e.g. brand lock)', async () => {
    mockMutate.mockRejectedValueOnce(new Error('The organization brand is locked'));
    render(<BrandKitProposalCard op={link} onResult={onResult} />);
    confirm();
    await waitFor(() => expect(mockToastError).toHaveBeenCalledWith('brandKit.failedTitle', 'The organization brand is locked'));
    expect(onResult).not.toHaveBeenCalled();
    expect(mockTrack).not.toHaveBeenCalled();
  });
});

describe('SettingsProposalCard', () => {
  it('lists each change and applies them through updateForm', async () => {
    render(<SettingsProposalCard op={settings} onResult={onResult} />);
    expect(screen.getByText(/settings.items.maxResponses.on/)).toHaveTextContent('100');
    expect(screen.getByText(/settings.items.saveProgress.off/)).toBeInTheDocument();
    confirm();
    await waitFor(() => expect(onResult).toHaveBeenCalledWith('applied'));
    expect(mockMutate).toHaveBeenCalledWith({ variables: { id: 'form-1', input: { settings: settings.settings } } });
    expect(mockTrack).toHaveBeenCalledWith('settings_change', 'accepted', 2);
  });

  it('keeps limits set after it was proposed', async () => {
    const timeWindow = { enabled: true, endDate: '2099-01-31' };
    mockQuery.mockResolvedValue({ data: { form: { settings: { submissionLimits: { __typename: 'X', maxResponses: { __typename: 'Y', enabled: true, limit: 5 }, timeWindow } } } } });
    render(<SettingsProposalCard op={settings} onResult={onResult} />);
    confirm();
    await waitFor(() => expect(onResult).toHaveBeenCalledWith('applied'));
    expect(mockMutate.mock.calls[0][0].variables.input.settings.submissionLimits).toEqual({ maxResponses: { enabled: true, limit: 100 }, timeWindow });
  });

  it('shows the server error and stays open', async () => {
    mockMutate.mockRejectedValueOnce(new Error('owner permissions required'));
    render(<SettingsProposalCard op={settings} onResult={onResult} />);
    confirm();
    await waitFor(() => expect(mockToastError).toHaveBeenCalledWith('settings.failedTitle', 'owner permissions required'));
    expect(onResult).not.toHaveBeenCalled();
  });
});

describe.each([
  ['brand kit', BrandKitProposalCard, link, 'brand_kit', 1],
  ['settings', SettingsProposalCard, settings, 'settings_change', 2],
] as Array<[string, React.FC<any>, object, string, number]>)('%s card', (_name, Card, op, metric, count) => {
  it('dismisses without calling the server', () => {
    render(<Card op={op} onResult={onResult} />);
    fireEvent.click(screen.getByText('dismiss'));
    expect(mockMutate).not.toHaveBeenCalled();
    expect(onResult).toHaveBeenCalledWith('dismissed');
    expect(mockTrack).toHaveBeenCalledWith(metric, 'dismissed', count);
  });

  it('shows the decision instead of the buttons afterwards', () => {
    render(<Card op={op} result={{ outcome: 'applied' }} onResult={onResult} />);
    expect(screen.getByRole('status')).toHaveTextContent('applied');
    expect(screen.queryByTestId('ai-card-confirm')).not.toBeInTheDocument();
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
