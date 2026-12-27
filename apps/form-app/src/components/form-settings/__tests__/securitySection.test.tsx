import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import FormSettingsContainer from '../FormSettingsContainer';

// The shared @dculus/types stub has no settings helpers
jest.mock('@dculus/types', () => ({
  ...jest.requireActual('@dculus/types'),
  isBotProtectionEnabled: (s?: { botProtection?: { enabled?: boolean } }) => s?.botProtection?.enabled === true,
}));
jest.mock('../../../hooks/useTranslation', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('../GeneralSettings', () => ({ __esModule: true, default: () => <div data-testid="general" /> }));
jest.mock('../BotProtectionSettings', () => ({
  __esModule: true,
  default: () => <div data-testid="bot-protection-settings" />,
}));
jest.mock('../AccessControlSettings', () => ({ __esModule: true, default: () => null }));
jest.mock('../QuizSettings', () => ({ __esModule: true, default: () => null }));
jest.mock('../ResponseCopySettings', () => ({ __esModule: true, default: () => null }));
jest.mock('../SubmissionLimitsSettings', () => ({ __esModule: true, default: () => null }));

type ConfigWindow = { __APP_CONFIG__?: Record<string, string> };

const renderSecurity = (enabled: boolean) => {
  const settings = { botProtection: { enabled } };
  const props = { form: { id: 'f1', settings }, settings, isSaving: false, errors: {} } as never;
  render(
    <MemoryRouter initialEntries={['/?section=security']}>
      <FormSettingsContainer {...(props as object as React.ComponentProps<typeof FormSettingsContainer>)} />
    </MemoryRouter>
  );
};

describe('bot protection section', () => {
  afterEach(() => {
    delete (globalThis as ConfigWindow).__APP_CONFIG__;
  });

  it('is shown when the instance does not say otherwise (cloud)', () => {
    renderSecurity(false);
    expect(screen.getByTestId('bot-protection-settings')).toBeTruthy();
  });

  it('is hidden without Turnstile keys', () => {
    (globalThis as ConfigWindow).__APP_CONFIG__ = { VITE_FEATURE_BOT_PROTECTION: 'false' };
    renderSecurity(false);
    expect(screen.queryByTestId('bot-protection-settings')).toBeNull();
    expect(screen.getByTestId('general')).toBeTruthy();
  });

  it('stays reachable without keys while it is on, so it can be turned off', () => {
    (globalThis as ConfigWindow).__APP_CONFIG__ = { VITE_FEATURE_BOT_PROTECTION: 'false' };
    renderSecurity(true);
    expect(screen.getByTestId('bot-protection-settings')).toBeTruthy();
  });
});
