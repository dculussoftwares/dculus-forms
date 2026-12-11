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

  it('sends only when the card index moves forward', () => {
    const { result } = renderHook(() => useFormAnalytics({ formId: 'f1' }));
    act(() => {
      result.current.trackStepProgress('p1::a', 0, 3);
      result.current.trackStepProgress('p1::b', 1, 3);
      result.current.trackStepProgress('p1::a', 0, 3); // went back
      result.current.trackStepProgress('p1::b', 1, 3); // same again
      result.current.trackStepProgress('p2::c', 2, 3);
    });
    expect(stepCalls()).toHaveLength(3);
  });

  it('sends nothing when analytics are disabled', () => {
    const { result } = renderHook(() => useFormAnalytics({ formId: 'f1', enabled: false }));
    act(() => result.current.trackStepProgress('p1::a', 0, 3));
    expect(stepCalls()).toHaveLength(0);
  });
});
