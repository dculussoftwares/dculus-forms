import { render, screen, fireEvent } from '@testing-library/react';
import BotProtectionSettings from '../BotProtectionSettings';
import mockEnBotProtection from '../../../locales/en/botProtectionSettings.json';

jest.mock('@/hooks/useTranslation', () => ({
  useTranslation: () => ({
    t: (key: string) => {
      let node: unknown = mockEnBotProtection;
      for (const segment of key.split('.')) {
        node = node && typeof node === 'object' ? (node as Record<string, unknown>)[segment] : undefined;
      }
      return typeof node === 'string' ? node : key;
    },
  }),
}));

jest.mock('@dculus/ui', () => {
  const React = jest.requireActual('react');
  return {
    Button: ({ children, ...props }: any) => React.createElement('button', props, children),
    Label: ({ children, ...props }: any) => React.createElement('label', props, children),
    Switch: ({ checked, onCheckedChange, ...props }: any) =>
      React.createElement('input', {
        type: 'checkbox',
        checked,
        onChange: (e: any) => onCheckedChange?.(e.target.checked),
        ...props,
      }),
  };
});

const renderPanel = (overrides: Partial<React.ComponentProps<typeof BotProtectionSettings>> = {}) => {
  const props = { enabled: false, isSaving: false, onUpdate: jest.fn(), onSave: jest.fn(), ...overrides };
  render(<BotProtectionSettings {...props} />);
  return props;
};

describe('BotProtectionSettings', () => {
  it('reflects the enabled state and reports toggles', () => {
    const props = renderPanel({ enabled: false });
    const toggle = screen.getByTestId('bot-protection-checkbox') as HTMLInputElement;
    expect(toggle.checked).toBe(false);
    fireEvent.click(toggle);
    expect(props.onUpdate).toHaveBeenCalledWith(true);
  });

  it('saves on click and disables the button while saving', () => {
    const props = renderPanel();
    fireEvent.click(screen.getByTestId('save-bot-protection-button'));
    expect(props.onSave).toHaveBeenCalledTimes(1);
  });

  it('disables the save button while saving', () => {
    renderPanel({ isSaving: true });
    expect(screen.getByTestId('save-bot-protection-button')).toBeDisabled();
  });
});
