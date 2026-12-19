import type { AutomationNode } from './layout';
import type { AutomationActionNodeData } from './types';
import { getActionManifest } from './actionCatalog';
import { triggerTypeI18nKey } from '../triggerTypes';

type Translate = (key: string, options?: any) => string;

/**
 * Plain-text name of a canvas node (same wording as the card title). React Flow exposes
 * every node wrapper as a focusable `role=group`; without a name screen readers hear an
 * anonymous group, and every "+" / remove button reads identically.
 */
export function getNodeLabel(node: AutomationNode, triggerType: string, t: Translate): string {
  switch (node.type) {
    case 'trigger':
      return t(`triggerTypes.${triggerTypeI18nKey(triggerType)}`, {
        defaultValue: t('builder.nodes.trigger.title'),
      });
    case 'delay':
      return t('builder.nodes.delay.title');
    case 'condition':
      return t('builder.nodes.condition.title');
    case 'digest':
      return t('builder.nodes.digest.title');
    case 'end':
      return t('builder.nodes.end.title');
    case 'action': {
      const data = node.data as AutomationActionNodeData;
      return data.name || getActionManifest(data.actionType)?.name || data.actionType;
    }
    default:
      return '';
  }
}
