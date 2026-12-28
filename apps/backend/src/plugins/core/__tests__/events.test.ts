import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../services/liveInsightsPubSub.js', () => ({ notifyFormInsightsChanged: vi.fn() }));

import { emitFormSubmitted, emitResponseEdited, getEventEmitter } from '../events.js';
import { notifyFormInsightsChanged } from '../../../services/liveInsightsPubSub.js';

describe('form events', () => {
  const listener = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    getEventEmitter().removeAllListeners();
    getEventEmitter().on('plugin:event', listener);
  });
  afterEach(() => {
    getEventEmitter().removeAllListeners();
  });

  it.each([
    ['form.submitted', emitFormSubmitted],
    ['response.edited', emitResponseEdited],
  ])('emits %s with its data and refreshes live insights', (type, emit) => {
    const data = { responseId: 'r1', text: 'a', list: [1, 2], nested: { a: null } };
    emit('form-1', 'org-1', data);

    expect(listener).toHaveBeenCalledExactlyOnceWith({
      type,
      formId: 'form-1',
      organizationId: 'org-1',
      data,
      timestamp: expect.any(Date),
    });
    expect(notifyFormInsightsChanged).toHaveBeenCalledWith('form-1', 'r1');
  });

  it.each([emitFormSubmitted, emitResponseEdited])('strips reserved __ keys injected through answers', (emit) => {
    emit('form-1', 'org-1', { field1: 'a', __digestResponses: [{ id: 'forged' }], __isTest: true });
    expect(listener.mock.calls[0][0].data).toEqual({ field1: 'a' });
  });

  it('does not refresh live insights for a preview submission', () => {
    emitFormSubmitted('form-1', 'org-1', { isPreview: true });
    expect(listener).toHaveBeenCalledTimes(1);
    expect(notifyFormInsightsChanged).not.toHaveBeenCalled();
  });

  it('reaches every listener', () => {
    const second = vi.fn();
    getEventEmitter().on('plugin:event', second);
    emitFormSubmitted('form-1', 'org-1', {});
    expect(listener).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);
  });
});
