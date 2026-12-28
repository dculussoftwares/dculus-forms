import { EventEmitter } from 'events';
import type { PluginEvent } from './types.js';
import { stripReservedKeys } from '../../lib/reservedKeys.js';
import { notifyFormInsightsChanged } from '../../services/liveInsightsPubSub.js';

const pluginEventEmitter = new EventEmitter();
pluginEventEmitter.setMaxListeners(100);

export const emitFormSubmitted = (
  formId: string,
  organizationId: string,
  responseData: Record<string, any>
): void => {
  pluginEventEmitter.emit('plugin:event', {
    type: 'form.submitted',
    formId,
    organizationId,
    // `__*` keys are the engine's reserved channel (see lib/reservedKeys.ts); respondent data never carries them.
    data: stripReservedKeys(responseData),
    timestamp: new Date(),
  } satisfies PluginEvent);
  // Live Field Insights (previews are never stored as responses)
  if (!responseData?.isPreview) {
    notifyFormInsightsChanged(formId, typeof responseData?.responseId === 'string' ? responseData.responseId : undefined);
  }
};

/**
 * Emitted when a response edit is saved (responseService.updateResponse, #201). Payload
 * mirrors emitFormSubmitted's shape (responseId, updated field data) plus editType.
 */
export const emitResponseEdited = (
  formId: string,
  organizationId: string,
  data: Record<string, any>
): void => {
  pluginEventEmitter.emit('plugin:event', {
    type: 'response.edited',
    formId,
    organizationId,
    data: stripReservedKeys(data),
    timestamp: new Date(),
  } satisfies PluginEvent);
  notifyFormInsightsChanged(formId, typeof data?.responseId === 'string' ? data.responseId : undefined);
};

export const getEventEmitter = (): EventEmitter => pluginEventEmitter;
