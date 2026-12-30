import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { PublishAIReview } from '../PublishAIReview';
import { requestPublishReview } from '../../../lib/aiChatApi';

jest.mock('../../../hooks/useTranslation', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('../../../hooks/useAIChat', () => ({ chatErrorKind: (error: Error) => error.message }));
jest.mock('../../../lib/aiChatApi', () => ({ requestPublishReview: jest.fn() }));
jest.mock('../../../lib/upgradeAnalytics', () => ({ pricingPath: () => '/pricing' }));
jest.mock('../GradientSparkles.js', () => ({ GradientSparkles: () => null }), { virtual: true });
jest.mock('@dculus/utils', () => ({ trackEvent: jest.fn() }));
jest.mock('@dculus/ui', () => ({
  Button: ({ children, onClick, disabled }: any) => <button onClick={onClick} disabled={disabled}>{children}</button>,
}));

const review = requestPublishReview as jest.Mock;
const onIssues = jest.fn();
const start = () => {
  const view = render(<PublishAIReview open formId="f1" organizationId="o1" onIssues={onIssues} />);
  fireEvent.click(screen.getByRole('button'));
  return view;
};

beforeEach(() => jest.clearAllMocks());

describe('PublishAIReview', () => {
  it('hands issues over to the chat', async () => {
    review.mockResolvedValue({ issueCount: 2, conversationId: 'c1' });
    start();
    expect(screen.getByRole('button')).toBeDisabled();
    await waitFor(() => expect(onIssues).toHaveBeenCalledWith('c1'));
  });

  it('confirms a clean form in place', async () => {
    review.mockResolvedValue({ issueCount: 0, conversationId: null });
    start();
    expect(await screen.findByText('preflight.aiReview.cleanTitle')).toBeInTheDocument();
    expect(onIssues).not.toHaveBeenCalled();
  });

  it('says why it failed and can be tried again', async () => {
    review.mockRejectedValueOnce(new Error('busy')).mockResolvedValueOnce({ issueCount: 0, conversationId: null });
    start();
    expect(await screen.findByText('error.busy')).toBeInTheDocument();
    fireEvent.click(screen.getByText('error.retry'));
    expect(await screen.findByText('preflight.aiReview.cleanTitle')).toBeInTheDocument();
  });

  it('links to the plans instead of retrying without credits', async () => {
    review.mockRejectedValue(new Error('credits'));
    start();
    expect(await screen.findByText('tokenMeter.upgrade')).toHaveAttribute('href', '/pricing');
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('drops the check as soon as the dialog closes, before it unmounts', async () => {
    let finish: (value: unknown) => void = () => undefined;
    review.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    const { rerender } = start();
    rerender(<PublishAIReview open={false} formId="f1" organizationId="o1" onIssues={onIssues} />);
    await act(async () => finish({ issueCount: 1, conversationId: 'c1' }));
    expect(onIssues).not.toHaveBeenCalled();
    expect(screen.getByRole('button')).toBeEnabled();
  });

  it('never opens the chat after the dialog was closed', async () => {
    let finish: (value: unknown) => void = () => undefined;
    review.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    const { unmount } = start();
    unmount();
    expect(review.mock.calls[0][1].aborted).toBe(true);
    finish({ issueCount: 1, conversationId: 'c1' });
    await Promise.resolve();
    expect(onIssues).not.toHaveBeenCalled();
  });
});
