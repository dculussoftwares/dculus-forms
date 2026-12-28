import { getFrontendPlugin, getMetadataViewer, getPluginColumns } from '../registry';

describe('leftover ai-tagger integrations', () => {
  it('add no response column and resolve to no plugin', () => {
    expect(getPluginColumns([{ type: 'ai-tagger', id: 'p1', config: { tags: [] } }])).toEqual([]);
    expect(getFrontendPlugin('ai-tagger')).toBeUndefined();
    expect(getMetadataViewer('ai-tagger')).toBeUndefined();
  });
});
