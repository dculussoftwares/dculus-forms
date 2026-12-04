import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.hoisted(() => {
  window.matchMedia ??= ((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => undefined,
    removeListener: () => undefined,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
});

import { act, renderHook } from '@testing-library/react';
import { useFormResponseStore } from '@dculus/ui';
import { DEVICE_DRAFT_DEBOUNCE_MS, useDeviceDraft } from './useDeviceDraft';
import { readDeviceDraft, writeDeviceDraft } from '../lib/deviceDraft';
import type { DraftData } from '../lib/draftData';

const setup = (opts: { enabled?: boolean; baseline?: DraftData; seededDefaults?: DraftData } = {}) =>
  renderHook((props: { enabled: boolean }) =>
    useDeviceDraft({
      formId: 'form-1',
      enabled: props.enabled,
      baseline: opts.baseline ?? {},
      seededDefaults: opts.seededDefaults ?? {},
    }),
    { initialProps: { enabled: opts.enabled ?? true } }
  );

const type = (fieldId: string, value: unknown) =>
  act(() => {
    useFormResponseStore.getState().setFieldValue('p1', fieldId, value);
  });

const wait = () =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(DEVICE_DRAFT_DEBOUNCE_MS);
  });

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  useFormResponseStore.getState().clearAllResponses();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('useDeviceDraft', () => {
  it('keeps the answers shortly after the respondent types', async () => {
    setup();
    type('name', 'Ada');
    expect(readDeviceDraft('form-1')).toBeNull();
    await wait();
    expect(readDeviceDraft('form-1')?.answers).toEqual({ name: 'Ada' });
  });

  it('remembers the page on screen', async () => {
    const { result } = setup();
    type('name', 'Ada');
    act(() => result.current.setCurrentPage('p2'));
    expect(readDeviceDraft('form-1')?.currentPageId).toBe('p2');
  });

  it('keeps nothing while the form only holds what it opened with', async () => {
    setup({ baseline: { ref: 'newsletter' }, seededDefaults: { rating: 3 } });
    type('ref', 'newsletter');
    type('rating', 3);
    await wait();
    expect(readDeviceDraft('form-1')).toBeNull();
  });

  it("keeps the clearing of a link's prefilled answer", async () => {
    setup({ baseline: { ref: 'newsletter' } });
    type('ref', 'newsletter');
    await wait();
    expect(readDeviceDraft('form-1')).toBeNull();
    type('ref', '');
    await wait();
    expect(readDeviceDraft('form-1')?.answers).toEqual({});
  });

  it('files a waiting change under the form it was made on', async () => {
    const { rerender } = renderHook(
      (props: { formId: string }) =>
        useDeviceDraft({ formId: props.formId, enabled: true, baseline: {}, seededDefaults: {} }),
      { initialProps: { formId: 'form-1' } }
    );
    type('name', 'Ada');
    rerender({ formId: 'form-2' });
    expect(readDeviceDraft('form-1')?.answers).toEqual({ name: 'Ada' });
    expect(readDeviceDraft('form-2')).toBeNull();
  });

  it('removes the copy once the answers are cleared again', async () => {
    setup();
    type('name', 'Ada');
    await wait();
    type('name', '');
    await wait();
    expect(readDeviceDraft('form-1')).toBeNull();
  });

  it('writes a waiting change at once when the tab is hidden', () => {
    setup();
    type('name', 'Ada');
    window.dispatchEvent(new Event('pagehide'));
    expect(readDeviceDraft('form-1')?.answers).toEqual({ name: 'Ada' });
  });

  it('keeps the last change when it is turned off, then stops', async () => {
    const { rerender } = setup();
    type('name', 'Ada');
    rerender({ enabled: false });
    expect(readDeviceDraft('form-1')?.answers).toEqual({ name: 'Ada' });
    type('name', 'Grace');
    await wait();
    expect(readDeviceDraft('form-1')?.answers).toEqual({ name: 'Ada' });
  });

  it('does nothing while off', async () => {
    setup({ enabled: false });
    type('name', 'Ada');
    await wait();
    expect(readDeviceDraft('form-1')).toBeNull();
  });

  it('forgets the copy and any waiting write on discard', async () => {
    writeDeviceDraft('form-1', { name: 'Old' }, null);
    const { result } = setup();
    type('name', 'Ada');
    act(() => result.current.discard());
    await wait();
    expect(readDeviceDraft('form-1')).toBeNull();
  });
});
