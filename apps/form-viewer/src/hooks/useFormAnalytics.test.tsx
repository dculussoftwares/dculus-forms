import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';

const mutate = vi.fn(() => Promise.resolve({}));
vi.mock('@apollo/client/react', () => ({ useMutation: () => [mutate, {}] }));
vi.mock('../lib/sessionId', () => ({ getOrCreateSessionId: () => 'session-12345' }));
vi.mock('@dculus/utils', () => ({ trackEvent: vi.fn() }));

import { useFormAnalytics } from './useFormAnalytics';

const stepCalls = () =>
  mutate.mock.calls.filter((c) => (c as unknown[])[0] && JSON.stringify(c).includes('stepKey'));

describe('useFormAnalytics.trackStepProgress', () => {
  beforeEach(() => mutate.mockClear());

  it('sends only when the card index moves forward', async () => {
    const { result } = renderHook(() => useFormAnalytics({ formId: 'f1' }));
    await act(async () => {
      result.current.trackStepProgress('p1::a', 0, 3);
      result.current.trackStepProgress('p1::b', 1, 3);
      result.current.trackStepProgress('p1::a', 0, 3); // went back
      result.current.trackStepProgress('p1::b', 1, 3); // same again
      result.current.trackStepProgress('p2::c', 2, 3);
      await Promise.resolve();
    });
    expect(stepCalls()).toHaveLength(3);
  });

  it('holds step progress until the view row has been tracked', async () => {
    // The card renderer reports its first card before the view mutation settles
    let finishView: () => void = () => undefined;
    mutate.mockImplementationOnce(() => new Promise((resolve) => { finishView = () => resolve({}); }));
    const { result } = renderHook(() => useFormAnalytics({ formId: 'f1' }));
    await act(async () => {
      result.current.trackStepProgress('p1::a', 0, 3);
      await Promise.resolve();
    });
    expect(stepCalls()).toHaveLength(0);
    await act(async () => {
      finishView();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(stepCalls()).toHaveLength(1);
  });

  it('sends nothing when analytics are disabled', () => {
    const { result } = renderHook(() => useFormAnalytics({ formId: 'f1', enabled: false }));
    act(() => result.current.trackStepProgress('p1::a', 0, 3));
    expect(stepCalls()).toHaveLength(0);
  });
});
