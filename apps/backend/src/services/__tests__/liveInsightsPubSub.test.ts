import { describe, it, expect, vi } from 'vitest';

const listByForm = vi.fn();
vi.mock('../../repositories/responseRepository.js', () => ({ responseRepository: { listByForm: (...a: any[]) => listByForm(...a) } }));
vi.mock('../../lib/logger.js', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

import { countRealResponses } from '../liveInsightsPubSub.js';
import { AI_GENERATED_RESPONSE_SOURCE } from '../fakeResponseService.js';

describe('countRealResponses', () => {
  it('excludes AI-generated responses, matching the analytics population', async () => {
    listByForm.mockResolvedValue([
      { id: '1', metadata: null },
      { id: '2', metadata: { source: AI_GENERATED_RESPONSE_SOURCE } },
      { id: '3', metadata: { other: true } },
    ]);
    expect(await countRealResponses('f1')).toBe(2);
    expect(listByForm).toHaveBeenCalledWith('f1');
  });
});
