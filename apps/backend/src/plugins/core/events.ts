import { EventEmitter } from 'events';
import { executePluginsForForm } from './executor.js';
import type { PluginEvent } from './types.js';
import { logger } from '../../lib/logger.js';
import { stripReservedKeys } from '../../lib/reservedKeys.js';
import { notifyFormInsightsChanged } from '../../services/liveInsightsPubSub.js';

const pluginEventEmitter = new EventEmitter();
pluginEventEmitter.setMaxListeners(100);

export const initializePluginEvents = (): void => {
  logger.info('[Plugin Events] Initializing plugin event system...');

  pluginEventEmitter.on('plugin:event', async (event: PluginEvent) => {
    logger.info(`[Plugin Events] Event triggered: ${event.type}`, {
      formId: event.formId,
      organizationId: event.organizationId,
    });

    try {
      await executePluginsForForm(event.formId, event);
    } catch (error: any) {
      logger.error('[Plugin Events] Error executing plugins:', error);
    }
  });

  logger.info('[Plugin Events] Plugin event system initialized successfully');
};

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
 * Existing plugins never match this event unless a plugin instance explicitly declares
 * 'response.edited' in its `events` array (see executePluginsForForm's `has` filter) —
 * additive and safe for the existing Plugins feature.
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

export const emitPluginTest = (
  formId: string,
  organizationId: string,
  testData: Record<string, any> = {}
): void => {
  pluginEventEmitter.emit('plugin:event', {
    type: 'plugin.test',
    formId,
    organizationId,
    data: { test: true, message: 'This is a test event', ...testData },
    timestamp: new Date(),
  } satisfies PluginEvent);
};

export const getEventEmitter = (): EventEmitter => pluginEventEmitter;
