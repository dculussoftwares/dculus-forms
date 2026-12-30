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

  const sent = () => mockFetch.mock.calls.map(([, init]) => JSON.parse(init.body).outcome);

  it('does not let a retry overwrite a newer decision on the same card', async () => {
    mockFetch.mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ ok: true });
    const first = saveCardOutcome(input);
    await jest.advanceTimersByTimeAsync(100);
    const second = saveCardOutcome({ ...input, outcome: 'undone' });
    await jest.advanceTimersByTimeAsync(60_000);
    await Promise.all([first, second]);
    expect(sent()).toEqual(['applied', 'undone']);
  });

  it('sends a newer decision only after the older request has ended', async () => {
    let finish: (response: unknown) => void = () => undefined;
    mockFetch.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; })).mockResolvedValue({ ok: true });
    const first = saveCardOutcome(input);
    await jest.advanceTimersByTimeAsync(100);
    const second = saveCardOutcome({ ...input, outcome: 'undone' });
    await jest.advanceTimersByTimeAsync(100);
    expect(sent()).toEqual(['applied']);
    finish({ ok: true });
    await Promise.all([first, second]);
    expect(sent()).toEqual(['applied', 'undone']);
  });

  it('does not repeat a request the server will never accept', async () => {
    mockFetch.mockResolvedValue({ ok: false, status: 401 });
    await saveCardOutcome(input);
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });
});
