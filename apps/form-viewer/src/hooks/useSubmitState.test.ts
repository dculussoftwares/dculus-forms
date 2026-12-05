import { describe, it, expect } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useSubmitState } from './useSubmitState';

describe('useSubmitState', () => {
  it('starts idle and moves through a successful submit', () => {
    const { result } = renderHook(() => useSubmitState());
    expect(result.current.state).toEqual({ status: 'idle' });

    act(() => {
      expect(result.current.begin()).toBe(true);
    });
    expect(result.current.state).toEqual({ status: 'submitting' });

    act(() => result.current.succeed({ message: 'Thanks' }));
    expect(result.current.state).toEqual({ status: 'success', thankYou: { message: 'Thanks' } });
  });

  it('refuses a second submit before the first settles, even within one render', () => {
    const { result } = renderHook(() => useSubmitState());
    act(() => {
      expect(result.current.begin()).toBe(true);
      expect(result.current.begin()).toBe(false);
    });
  });

  it('keeps refusing after a success until reset', () => {
    const { result } = renderHook(() => useSubmitState());
    act(() => {
      result.current.begin();
      result.current.succeed({ message: 'Thanks' });
    });
    act(() => {
      expect(result.current.begin()).toBe(false);
    });
    act(() => result.current.reset());
    act(() => {
      expect(result.current.begin()).toBe(true);
    });
  });

  it('allows a retry after a failure, with the reason', () => {
    const { result } = renderHook(() => useSubmitState());
    act(() => {
      result.current.begin();
      result.current.fail('Request timed out.');
    });
    expect(result.current.state).toEqual({ status: 'error', message: 'Request timed out.' });
    act(() => {
      expect(result.current.begin()).toBe(true);
    });
  });

  it('moves a submit with no answer into waiting, then lets one retry through', () => {
    const { result } = renderHook(() => useSubmitState());
    act(() => {
      result.current.begin();
      result.current.wait();
    });
    expect(result.current.state).toEqual({ status: 'waiting' });

    // The online event, the backoff timer and "Send now" can all fire before
    // React re-renders: only the first gets through.
    act(() => {
      expect(result.current.begin()).toBe(true);
      expect(result.current.begin()).toBe(false);
      expect(result.current.begin()).toBe(false);
    });
    expect(result.current.state).toEqual({ status: 'submitting' });
  });

  it('can wait again after a retry fails, and finish with a success', () => {
    const { result } = renderHook(() => useSubmitState());
    act(() => {
      result.current.begin();
      result.current.wait();
    });
    act(() => {
      result.current.begin();
      result.current.wait();
    });
    expect(result.current.state).toEqual({ status: 'waiting' });
    act(() => {
      result.current.begin();
      result.current.succeed({ message: 'Thanks' });
    });
    expect(result.current.state).toEqual({ status: 'success', thankYou: { message: 'Thanks' } });
    // A late retry after the success is refused.
    act(() => {
      expect(result.current.begin()).toBe(false);
    });
  });
});
