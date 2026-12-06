import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ShareLiveResults } from '../ShareLiveResults';

const mockToastSuccess = jest.fn();
const mockToastError = jest.fn();
let mockShare: any;

jest.mock('../../../hooks/useTranslation', () => ({
  useTranslation: () => ({ t: (key: string) => key, locale: 'en' }),
}));
jest.mock('../../../hooks/useLiveResultsShare', () => ({ useLiveResultsShare: (...a: any[]) => mockShare(...a) }));
jest.mock('@dculus/ui', () => {
  const React = jest.requireActual('react');
  const pass = ({ children }: any) => React.createElement('div', null, children);
  return {
    Button: ({ children, asChild, ...p }: any) =>
      asChild ? children : React.createElement('button', { type: 'button', ...p, variant: undefined }, children),
    Dialog: ({ children }: any) => React.createElement('div', null, children),
    DialogTrigger: pass,
    DialogContent: pass,
    DialogHeader: pass,
    DialogFooter: pass,
    DialogTitle: ({ children }: any) => React.createElement('h2', null, children),
    DialogDescription: ({ children }: any) => React.createElement('p', null, children),
    Input: (p: any) => React.createElement('input', p),
    Label: ({ children, ...p }: any) => React.createElement('label', p, children),
    Switch: ({ checked, onCheckedChange, ...p }: any) =>
      React.createElement('button', { role: 'switch', 'aria-checked': checked, onClick: () => onCheckedChange(!checked), ...p }),
    toastSuccess: (...a: any[]) => mockToastSuccess(...a),
    toastError: (...a: any[]) => mockToastError(...a),
  };
});

const URL_ = 'http://viewer.test/live/tok';
const share = (over: Record<string, unknown> = {}) => ({
  enabled: false,
  token: null,
  url: null,
  questions: ['Pick', 'Grid'],
  loading: false,
  saving: false,
  setEnabled: jest.fn().mockResolvedValue('tok'),
  regenerate: jest.fn().mockResolvedValue('tok2'),
  ...over,
});

describe('ShareLiveResults', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockShare = jest.fn(() => share());
  });

  it('renders nothing and does not query without edit permission', () => {
    const { container } = render(<ShareLiveResults formId="f1" canEdit={false} />);
    expect(container).toBeEmptyDOMElement();
    expect(mockShare).toHaveBeenCalledWith('f1', true);
  });

  it('enables live results with the switch and shows a toast', async () => {
    const s = share();
    mockShare = jest.fn(() => s);
    render(<ShareLiveResults formId="f1" canEdit />);
    expect(screen.queryByLabelText('linkLabel')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('switch'));
    // An inline confirmation comes first; nothing is published yet.
    expect(screen.getByText('enableConfirmDescription')).toBeInTheDocument();
    expect(screen.getByTestId('live-results-questions')).toBeInTheDocument();
    expect(s.setEnabled).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'enableConfirm' }));
    await waitFor(() => expect(s.setEnabled).toHaveBeenCalledWith(true));
    expect(mockToastSuccess).toHaveBeenCalledWith('enabledToast');
  });

  it('shows the public URL and copies it', async () => {
    const writeText = jest.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    mockShare = jest.fn(() => share({ enabled: true, token: 'tok', url: URL_ }));
    render(<ShareLiveResults formId="f1" canEdit />);
    expect(screen.getByLabelText('linkLabel')).toHaveValue(URL_);
    fireEvent.click(screen.getByRole('button', { name: /copy/ }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(URL_));
    expect(mockToastSuccess).toHaveBeenCalledWith('copiedTitle', 'copiedDescription');
  });

  it('reports a failed copy', async () => {
    Object.assign(navigator, { clipboard: { writeText: jest.fn().mockRejectedValue(new Error('no')) } });
    mockShare = jest.fn(() => share({ enabled: true, token: 'tok', url: URL_ }));
    render(<ShareLiveResults formId="f1" canEdit />);
    fireEvent.click(screen.getByRole('button', { name: /copy/ }));
    await waitFor(() => expect(mockToastError).toHaveBeenCalledWith('copyFailedTitle', 'copyFailedDescription'));
  });

  it('asks for confirmation before regenerating, and cancel does nothing', async () => {
    const s = share({ enabled: true, token: 'tok', url: URL_ });
    mockShare = jest.fn(() => s);
    render(<ShareLiveResults formId="f1" canEdit />);
    fireEvent.click(screen.getByRole('button', { name: /regenerate$/ }));
    expect(screen.getByText('regenerateConfirmDescription')).toBeInTheDocument();
    expect(s.regenerate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'cancel' }));
    expect(screen.queryByText('regenerateConfirmDescription')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /regenerate$/ }));
    fireEvent.click(screen.getByRole('button', { name: 'regenerateConfirm' }));
    await waitFor(() => expect(s.regenerate).toHaveBeenCalledTimes(1));
    expect(mockToastSuccess).toHaveBeenCalledWith('regeneratedToast');
  });

  it('cancelling the enable confirmation publishes nothing', () => {
    const s = share();
    mockShare = jest.fn(() => s);
    render(<ShareLiveResults formId="f1" canEdit />);
    fireEvent.click(screen.getByRole('switch'));
    fireEvent.click(screen.getByRole('button', { name: 'cancel' }));
    expect(screen.queryByText('enableConfirmDescription')).not.toBeInTheDocument();
    expect(s.setEnabled).not.toHaveBeenCalled();
  });

  it('lists the shared questions once enabled and warns when none can be shown', () => {
    mockShare = jest.fn(() => share({ enabled: true, token: 'tok', url: URL_ }));
    const { unmount } = render(<ShareLiveResults formId="f1" canEdit />);
    expect(screen.getByTestId('live-results-questions')).toBeInTheDocument();
    expect(screen.queryByTestId('live-results-no-questions')).not.toBeInTheDocument();
    unmount();
    mockShare = jest.fn(() => share({ enabled: true, token: 'tok', url: URL_, questions: [] }));
    render(<ShareLiveResults formId="f1" canEdit />);
    expect(screen.getByTestId('live-results-no-questions')).toHaveTextContent('noQuestionsWarning');
  });

  it('shows an error toast when the mutation fails', async () => {
    const s = share({ setEnabled: jest.fn().mockRejectedValue(new Error('x')) });
    mockShare = jest.fn(() => s);
    render(<ShareLiveResults formId="f1" canEdit />);
    fireEvent.click(screen.getByRole('switch'));
    fireEvent.click(screen.getByRole('button', { name: 'enableConfirm' }));
    await waitFor(() => expect(mockToastError).toHaveBeenCalledWith('errorTitle', 'errorDescription'));
  });
});
