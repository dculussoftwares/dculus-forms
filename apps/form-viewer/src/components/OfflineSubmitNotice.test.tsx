import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { ButtonHTMLAttributes } from 'react';
import OfflineSubmitNotice from './OfflineSubmitNotice';
import { OFFLINE_WAITING_MESSAGE, RETRYING_MESSAGE, RETRY_STOPPED_MESSAGE } from '../lib/submission';

// The real @dculus/ui needs browser APIs jsdom lacks; a plain button is enough here.
vi.mock('@dculus/ui', () => ({
  Button: (props: ButtonHTMLAttributes<HTMLButtonElement> & { size?: string }) => {
    const buttonProps = { ...props };
    delete buttonProps.size;
    return <button type="button" {...buttonProps} />;
  },
}));

describe('OfflineSubmitNotice', () => {
  it('tells an offline respondent the response goes out when they are back', () => {
    render(<OfflineSubmitNotice online={false} autoRetryPending={false} onSendNow={() => undefined} />);
    expect(screen.getByRole('status')).toHaveTextContent(OFFLINE_WAITING_MESSAGE);
  });

  it('says another try is coming while online but failing, and when the tries ran out', () => {
    const { rerender } = render(
      <OfflineSubmitNotice online autoRetryPending onSendNow={() => undefined} />
    );
    expect(screen.getByTestId('offline-submit-message')).toHaveTextContent(RETRYING_MESSAGE);

    rerender(<OfflineSubmitNotice online autoRetryPending={false} onSendNow={() => undefined} />);
    expect(screen.getByTestId('offline-submit-message')).toHaveTextContent(RETRY_STOPPED_MESSAGE);
  });

  it('sends at once from "Send now"', () => {
    const onSendNow = vi.fn();
    render(<OfflineSubmitNotice online={false} autoRetryPending={false} onSendNow={onSendNow} />);
    fireEvent.click(screen.getByRole('button', { name: 'Send now' }));
    expect(onSendNow).toHaveBeenCalledTimes(1);
  });
});
