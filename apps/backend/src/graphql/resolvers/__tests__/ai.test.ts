import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../../services/aiService.js', async () => {
  const actual = await vi.importActual<typeof import('../../../services/aiService.js')>('../../../services/aiService.js');
  return { countGeneratedSections: actual.countGeneratedSections, generateFormWithAI: vi.fn() };
});
vi.mock('../../../services/aiUsageService.js', () => ({
  checkAITokenBudget: vi.fn(),
  recordAITokenUsage: vi.fn(),
  getAITokenUsage: vi.fn(),
}));
vi.mock('../../../middleware/better-auth-middleware.js', () => ({
  requireAuth: vi.fn(),
  requireOrganizationMembership: vi.fn(),
}));
vi.mock('../../../lib/productAnalyticsContext.js', () => ({ trackOrgEvent: vi.fn() }));
vi.mock('../../../lib/logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

import { aiResolvers } from '../ai.js';
import { generateFormWithAI } from '../../../services/aiService.js';
import { checkAITokenBudget } from '../../../services/aiUsageService.js';
import { trackOrgEvent } from '../../../lib/productAnalyticsContext.js';

const context = { auth: { user: { id: 'user_1' }, session: {} } } as any;

const generated = {
  suggestedTitle: 'Secret title',
  tokensUsed: 1200,
  layout: { content: '<h1>Secret</h1>', customCTAButtonName: 'Go' },
  fields: [
    { type: 'text', label: 'Secret label', section: 'About you' },
    { type: 'email', label: 'Email', section: 'About you' },
    { type: 'rating', label: 'Score', section: 'Feedback' },
  ],
};

describe('generateFormWithAI resolver — tracking', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(checkAITokenBudget).mockResolvedValue({ allowed: true, used: 0, limit: 100 } as any);
  });

  it('tracks ai_form_generated with the shape only', async () => {
    vi.mocked(generateFormWithAI).mockResolvedValueOnce(generated as any);
    await aiResolvers.Mutation.generateFormWithAI(
      null,
      { prompt: 'a secret prompt', organizationId: 'org_1', mode: 'professional', quiz: true },
      context
    );

    expect(trackOrgEvent).toHaveBeenCalledTimes(1);
    expect(trackOrgEvent).toHaveBeenCalledWith('ai_form_generated', 'org_1', {
      profileId: 'user_1',
      properties: { mode: 'professional', quiz: true, field_count: 3, section_count: 2 },
    });
    const serialized = JSON.stringify(vi.mocked(trackOrgEvent).mock.calls);
    expect(serialized).not.toContain('secret');
    expect(serialized).not.toContain('Secret');
  });

  it('does not track a failed generation', async () => {
    vi.mocked(generateFormWithAI).mockRejectedValueOnce(new Error('model down'));
    await expect(
      aiResolvers.Mutation.generateFormWithAI(null, { prompt: 'a form', organizationId: 'org_1' }, context)
    ).rejects.toThrow();
    expect(trackOrgEvent).not.toHaveBeenCalled();
  });
});
