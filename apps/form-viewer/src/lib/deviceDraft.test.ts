import { describe, it, expect, beforeEach } from 'vitest';
import { DEVICE_DRAFT_MAX_AGE_MS, clearDeviceDraft, readDeviceDraft, writeDeviceDraft } from './deviceDraft';

const KEY = 'dculus_device_draft:form-1';
const NOW = Date.parse('2026-12-01T10:00:00.000Z');

describe('device drafts', () => {
  beforeEach(() => localStorage.clear());

  it('reads back what was written', () => {
    writeDeviceDraft('form-1', { name: 'Ada' }, 'p2', NOW);
    expect(readDeviceDraft('form-1', NOW)).toEqual({
      answers: { name: 'Ada' },
      currentPageId: 'p2',
      savedAt: '2026-12-01T10:00:00.000Z',
    });
  });

  it('keeps each form apart', () => {
    writeDeviceDraft('form-1', { name: 'Ada' }, null, NOW);
    expect(readDeviceDraft('form-2', NOW)).toBeNull();
  });

  it('keeps an empty set, which records cleared link answers', () => {
    writeDeviceDraft('form-1', {}, 'p1', NOW);
    expect(readDeviceDraft('form-1', NOW)).toEqual({ answers: {}, currentPageId: 'p1', savedAt: new Date(NOW).toISOString() });
  });

  it('forgets answers older than the limit', () => {
    writeDeviceDraft('form-1', { name: 'Ada' }, null, NOW);
    expect(readDeviceDraft('form-1', NOW + DEVICE_DRAFT_MAX_AGE_MS + 1)).toBeNull();
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it('drops a damaged copy', () => {
    localStorage.setItem(KEY, '{not json');
    expect(readDeviceDraft('form-1', NOW)).toBeNull();
    localStorage.setItem(KEY, JSON.stringify({ savedAt: 'yesterday', answers: { name: 'Ada' } }));
    expect(readDeviceDraft('form-1', NOW)).toBeNull();
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it('keeps only answers a draft may hold', () => {
    localStorage.setItem(
      KEY,
      JSON.stringify({ savedAt: new Date(NOW).toISOString(), currentPageId: 7, answers: { name: 'Ada', empty: '', bad: { x: 1 } } })
    );
    expect(readDeviceDraft('form-1', NOW)).toEqual({
      answers: { name: 'Ada' },
      currentPageId: null,
      savedAt: new Date(NOW).toISOString(),
    });
  });

  it('clears on request', () => {
    writeDeviceDraft('form-1', { name: 'Ada' }, null, NOW);
    clearDeviceDraft('form-1');
    expect(readDeviceDraft('form-1', NOW)).toBeNull();
  });
});
