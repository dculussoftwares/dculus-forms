import { describe, expect, it } from 'vitest';
import { parseRecallText } from '@dculus/types';
import { serializeRecallSelection } from './recallClipboard';

describe('serializeRecallSelection', () => {
  it('copies mentions as recall tokens that parse back into references', () => {
    const copied = serializeRecallSelection('Thanks @name!', [{ trigger: '@', value: 'name' }]);

    expect(copied).toBe('Thanks {{name}}!');
    expect(parseRecallText(copied)).toEqual([
      { kind: 'text', text: 'Thanks ' },
      { kind: 'ref', fieldId: 'name', raw: '{{name}}' },
      { kind: 'text', text: '!' },
    ]);
  });
});
