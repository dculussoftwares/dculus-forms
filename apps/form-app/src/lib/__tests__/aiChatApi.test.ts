jest.mock('../config', () => ({ getApiBaseUrl: () => '' }));
import { saveCardOutcome } from '../aiChatApi';

const input = { conversationId: 'c', messageId: 'm', toolCallId: 't', outcome: 'applied' as const };

describe('saveCardOutcome', () => {
  const mockFetch = jest.fn();
  beforeEach(() => {
    jest.useFakeTimers();
    mockFetch.mockReset();
    (global as { fetch: unknown }).fetch = mockFetch;
  });
  afterEach(() => jest.useRealTimers());

  it('keeps trying through an outage and stops once saved', async () => {
    mockFetch.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({ ok: false, status: 404 }).mockResolvedValueOnce({ ok: false, status: 500 }).mockResolvedValue({ ok: true });
    const saved = saveCardOutcome(input);
    await jest.advanceTimersByTimeAsync(60_000);
    await saved;
    expect(mockFetch).toHaveBeenCalledTimes(4);
  });

  it('does not repeat a request the server will never accept', async () => {
    mockFetch.mockResolvedValue({ ok: false, status: 401 });
    await saveCardOutcome(input);
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });
});
