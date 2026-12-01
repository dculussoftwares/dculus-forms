import { formatRecallToken } from '@dculus/types';

export interface RecallClipboardMention {
  trigger: string;
  value: string;
}

export const serializeRecallSelection = (
  text: string,
  mentions: readonly RecallClipboardMention[]
): string => {
  let serialized = text;
  for (const mention of mentions) {
    serialized = serialized.replace(
      `${mention.trigger}${mention.value}`,
      formatRecallToken(mention.value)
    );
  }
  return serialized;
};
