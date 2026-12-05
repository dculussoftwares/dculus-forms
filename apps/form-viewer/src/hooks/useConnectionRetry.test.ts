import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useConnectionRetry } from './useConnectionRetry';
import type { SubmitState } from './useSubmitState';

type Status = SubmitState['status'];

const DELAYS = [5_000, 15_000, 30_000];

let online = true;

function setOnline(value: boolean) {
  online = value;
  act(() => {
    window.dispatchEvent(new Event(value ? 'online' : 'offline'));
  });
}

function setup(initial: Status, retry = vi.fn()) {
  const hook = renderHook(({ status }: { status: Status }) => useConnectionRetry(status, retry, DELAYS), {
    initialProps: { status: initial },
  });
  return { ...hook, retry };
}

beforeEach(() => {
  online = true;
  vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => online);
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('useConnectionRetry', () => {
  it('does nothing unless a submit is waiting', () => {
    const { retry } = setup('idle');
    setOnline(false);
    setOnline(true);
    act(() => vi.advanceTimersByTime(60_000));
    expect(retry).not.toHaveBeenCalled();
  });

  it('retries as soon as the connection comes back', () => {
    online = false;
    const { result, retry } = setup('waiting');
    expect(result.current.online).toBe(false);
    // Offline: no timer, only the online event retries.
    act(() => vi.advanceTimersByTime(60_000));
    expect(retry).not.toHaveBeenCalled();

    setOnline(true);
    expect(retry).toHaveBeenCalledTimes(1);
    expect(result.current.online).toBe(true);
  });

  it('fires once when the online event and the backoff timer race', () => {
    const { retry, rerender } = setup('waiting');
    // The timer is due and the event fires in the same tick.
    act(() => {
      vi.advanceTimersByTime(4_999);
      window.dispatchEvent(new Event('online'));
      vi.advanceTimersByTime(10);
    });
    expect(retry).toHaveBeenCalledTimes(1);

    // A second online event before the page re-renders into "submitting".
    act(() => {
      window.dispatchEvent(new Event('online'));
    });
    expect(retry).toHaveBeenCalledTimes(1);

    rerender({ status: 'submitting' });
    act(() => vi.advanceTimersByTime(60_000));
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it('backs off 5 s, 15 s, 30 s while online but failing, then stops', () => {
    const { result, retry, rerender } = setup('waiting');
    expect(result.current.autoRetryPending).toBe(true);

    for (const [index, delay] of DELAYS.entries()) {
      act(() => vi.advanceTimersByTime(delay - 1));
      expect(retry).toHaveBeenCalledTimes(index);
      act(() => vi.advanceTimersByTime(1));
      expect(retry).toHaveBeenCalledTimes(index + 1);
      // The retry fails again.
      rerender({ status: 'submitting' });
      rerender({ status: 'waiting' });
    }

    expect(result.current.autoRetryPending).toBe(false);
    act(() => vi.advanceTimersByTime(10 * 60_000));
    expect(retry).toHaveBeenCalledTimes(DELAYS.length);
  });

  it('starts the backoff over when the connection comes back', () => {
    const { retry, rerender } = setup('waiting');
    act(() => vi.advanceTimersByTime(5_000));
    rerender({ status: 'submitting' });
    rerender({ status: 'waiting' });
    expect(retry).toHaveBeenCalledTimes(1);

    setOnline(false);
    setOnline(true);
    expect(retry).toHaveBeenCalledTimes(2);
    rerender({ status: 'submitting' });
    rerender({ status: 'waiting' });

    // Back at the first, shortest delay.
    act(() => vi.advanceTimersByTime(5_000));
    expect(retry).toHaveBeenCalledTimes(3);
  });

  it('cancels a scheduled retry when the submit settles', () => {
    const { retry, rerender } = setup('waiting');
    rerender({ status: 'success' });
    act(() => vi.advanceTimersByTime(60_000));
    setOnline(false);
    setOnline(true);
    expect(retry).not.toHaveBeenCalled();
  });

  it('cancels the timer when the connection drops, and waits for it to return', () => {
    const { retry, result } = setup('waiting');
    setOnline(false);
    expect(result.current.autoRetryPending).toBe(false);
    act(() => vi.advanceTimersByTime(60_000));
    expect(retry).not.toHaveBeenCalled();
    setOnline(true);
    expect(retry).toHaveBeenCalledTimes(1);
  });
});
