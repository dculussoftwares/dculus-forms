import type { PluginContext } from './context.js';

export type { PluginContext };

export interface PluginConfig {
  type: string;
  [key: string]: any;
}

export interface PluginEvent {
  type: 'form.submitted' | 'plugin.test' | 'plugin.provision' | 'plugin.rename' | 'response.edited' | 'schedule' | 'automation.backfill';
  formId: string;
  organizationId: string;
  data: Record<string, any>;
  timestamp: Date;
}

export type PluginHandler = (
  plugin: { id: string; config: PluginConfig },
  event: PluginEvent,
  context: PluginContext
) => Promise<any>;

/** Types whose feature was removed. Rows may still exist, so they are never run. */
export const RETIRED_PLUGIN_TYPES = ['ai-tagger'];
