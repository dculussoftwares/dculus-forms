// apps/backend/src/lib/__tests__/aiBrandSettingsTools.test.ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { DEFAULT_QUIZ_SETTINGS } from '@dculus/types';
import { createFormEditTools } from '../aiFormEditTools.js';
import { summarizeKitTokens } from '../aiBrandSettingsTools.js';
import { prisma } from '../prisma.js';

vi.mock('../prisma.js', () => ({
  prisma: {
    form: { findUnique: vi.fn() },
    organizationBrandKit: { findMany: vi.fn(), findUnique: vi.fn() },
    formPlugin: { findMany: vi.fn().mockResolvedValue([]), findFirst: vi.fn().mockResolvedValue(null) },
  },
}));

const mocked = prisma as unknown as {
  form: { findUnique: ReturnType<typeof vi.fn> };
  organizationBrandKit: { findMany: ReturnType<typeof vi.fn>; findUnique: ReturnType<typeof vi.fn> };
};

const SCHEMA = {
  pages: [{ id: 'page-1', title: 'Page 1', fields: [{ id: 'f-1', type: 'text_input_field', label: 'Name', required: true }] }],
};

const KITS = [
  { id: 'kit-a', name: 'Acme', isDefault: true, tokens: { version: 1, primaryColor: '#112233', headingFont: 'lora', radius: 'md' } },
  { id: 'kit-b', name: 'Acme Events', isDefault: false, tokens: { version: 1, primaryColor: '#aa0000' } },
];

const mockForm = (overrides: Record<string, unknown> = {}) =>
  mocked.form.findUnique.mockResolvedValue({
    organizationId: 'org-1',
    brandKitId: null,
    settings: {},
    organization: { brandLocked: false },
    ...overrides,
  });

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const tools = (opts: Record<string, unknown> = {}): any =>
  createFormEditTools(SCHEMA, {
    toolTier: 'full',
    formId: 'form-1',
    organizationId: 'org-1',
    memberRole: 'member',
    formPermission: 'EDITOR',
    ...opts,
  });

beforeEach(() => {
  vi.clearAllMocks();
  mockForm();
  mocked.organizationBrandKit.findMany.mockResolvedValue(KITS);
  mocked.organizationBrandKit.findUnique.mockResolvedValue({ name: 'Acme' });
});

describe('tool tiers', () => {
  const NAMES = ['listBrandKits', 'applyBrandKit', 'getFormSettings', 'proposeSettingsChange', 'setThankYouMessage'];

  it('offers the brand kit and settings tools on the full tier', () => {
    const keys = Object.keys(tools());
    for (const name of NAMES) expect(keys).toContain(name);
  });

  it.each(['core', 'minimal'] as const)('leaves them out of the %s tier', (toolTier) => {
    const keys = Object.keys(tools({ toolTier }));
    for (const name of NAMES) expect(keys).not.toContain(name);
  });
});

describe('summarizeKitTokens', () => {
  it('describes colours, fonts and radius in one line', () => {
    expect(summarizeKitTokens(KITS[0].tokens)).toBe('primary #112233, fonts lora/-, radius md');
  });

  it('falls back for a kit without tokens', () => {
    expect(summarizeKitTokens(null)).toBe('default look');
  });
});

describe('listBrandKits', () => {
  it('lists kits with the followed kit and lock state', async () => {
    mockForm({ brandKitId: 'kit-b' });
    const result = await tools().listBrandKits.execute({});
    expect(result).toMatchObject({ summary: '2 brand kits', followsKit: '"Acme Events"', locked: false, canChooseAnyKit: true });
    expect(result.kits[0]).toBe('kit-a|"Acme"|default|primary #112233, fonts lora/-, radius md');
  });

  it('refuses for a form of another organisation', async () => {
    mockForm({ organizationId: 'org-2' });
    const result = await tools().listBrandKits.execute({});
    expect(result).toEqual({ error: expect.stringContaining('unavailable') });
    expect(mocked.organizationBrandKit.findMany).not.toHaveBeenCalled();
  });
});

describe('applyBrandKit (proposal only)', () => {
  it('proposes linking by id', async () => {
    const result = await tools().applyBrandKit.execute({ kitId: 'kit-b', rationale: 'brand' });
    expect(result).toEqual({
      type: 'PROPOSE_APPLY_BRAND_KIT',
      kitId: 'kit-b',
      kitName: 'Acme Events',
      previousKitName: null,
      rationale: 'brand',
    });
  });

  it('resolves "default" and an exact name', async () => {
    expect((await tools().applyBrandKit.execute({ kitId: 'default', rationale: 'r' })).kitId).toBe('kit-a');
    expect((await tools().applyBrandKit.execute({ kitId: 'acme events', rationale: 'r' })).kitId).toBe('kit-b');
  });

  it('refuses an unknown kit and lists the names', async () => {
    const result = await tools().applyBrandKit.execute({ kitId: 'Nope', rationale: 'r' });
    expect(result.error).toContain('"Acme"');
  });

  it('refuses the kit the form already follows', async () => {
    mockForm({ brandKitId: 'kit-a' });
    const result = await tools().applyBrandKit.execute({ kitId: 'kit-a', rationale: 'r' });
    expect(result.error).toContain('already follows');
  });

  it('proposes detaching a linked form', async () => {
    mockForm({ brandKitId: 'kit-a' });
    const result = await tools().applyBrandKit.execute({ kitId: null, rationale: 'own look' });
    expect(result).toMatchObject({ type: 'PROPOSE_APPLY_BRAND_KIT', kitId: null, previousKitName: 'Acme' });
  });

  it('refuses to detach a form that follows no kit', async () => {
    const result = await tools().applyBrandKit.execute({ kitId: null, rationale: 'r' });
    expect(result.error).toContain('does not follow');
  });

  it('refuses when the organisation has no kits', async () => {
    mocked.organizationBrandKit.findMany.mockResolvedValue([]);
    const result = await tools().applyBrandKit.execute({ kitId: 'kit-a', rationale: 'r' });
    expect(result.error).toContain('no brand kits');
  });

  describe('locked brand', () => {
    beforeEach(() => mockForm({ organization: { brandLocked: true } }));

    it('lets a non-owner bring an unlinked form back to the default kit only', async () => {
      expect((await tools().applyBrandKit.execute({ kitId: 'kit-a', rationale: 'r' })).type).toBe('PROPOSE_APPLY_BRAND_KIT');
      expect((await tools().applyBrandKit.execute({ kitId: 'kit-b', rationale: 'r' })).error).toContain('locked');
    });

    it('refuses a non-owner switching or detaching a linked form', async () => {
      mockForm({ brandKitId: 'kit-a', organization: { brandLocked: true } });
      expect((await tools().applyBrandKit.execute({ kitId: 'kit-b', rationale: 'r' })).error).toContain('locked');
      expect((await tools().applyBrandKit.execute({ kitId: null, rationale: 'r' })).error).toContain('locked');
    });

    it('lets the organisation owner do anything', async () => {
      mockForm({ brandKitId: 'kit-a', organization: { brandLocked: true } });
      const owner = tools({ memberRole: 'owner' });
      expect((await owner.applyBrandKit.execute({ kitId: 'kit-b', rationale: 'r' })).type).toBe('PROPOSE_APPLY_BRAND_KIT');
      expect((await owner.applyBrandKit.execute({ kitId: null, rationale: 'r' })).type).toBe('PROPOSE_APPLY_BRAND_KIT');
    });
  });
});

describe('updateLayout on a form that follows a brand kit', () => {
  it('refuses colour and font changes and points at detaching', async () => {
    mockForm({ brandKitId: 'kit-a' });
    const result = await tools().updateLayout.execute({ tokens: { primaryColor: '#ff0000' } });
    expect(result.error).toContain('follows the brand kit "Acme"');
    expect(result.error).toContain('applyBrandKit');
  });

  it('says the brand is locked for non-owners', async () => {
    mockForm({ brandKitId: 'kit-a', organization: { brandLocked: true } });
    const result = await tools().updateLayout.execute({ tokens: { primaryColor: '#ff0000' } });
    expect(result.error).toContain('locked');
  });

  it('still changes the intro and the CTA of a linked form', async () => {
    mockForm({ brandKitId: 'kit-a' });
    const result = await tools().updateLayout.execute({ customCTAButtonName: 'Go' });
    expect(result).toEqual({ type: 'UPDATE_LAYOUT', customCTAButtonName: 'Go' });
  });

  it('changes tokens on a form without a kit', async () => {
    const result = await tools().updateLayout.execute({ tokens: { primaryColor: '#ff0000' } });
    expect(result).toMatchObject({ type: 'UPDATE_LAYOUT', tokens: { primaryColor: '#ff0000' } });
  });

  it('does not block the change when the form cannot be read (the builder checks again)', async () => {
    mocked.form.findUnique.mockRejectedValue(new Error('db down'));
    const result = await tools().updateLayout.execute({ tokens: { primaryColor: '#ff0000' } });
    expect(result.type).toBe('UPDATE_LAYOUT');
  });
});

describe('getFormSettings', () => {
  it('summarises the settings compactly', async () => {
    mockForm({
      settings: {
        submissionLimits: {
          maxResponses: { enabled: true, limit: 100 },
          timeWindow: { enabled: true, endDate: '2030-01-31' },
        },
        accessControl: { enabled: true, requireSignIn: true },
        saveProgress: { enabled: false },
        quiz: DEFAULT_QUIZ_SETTINGS,
      },
    });
    const result = await tools().getFormSettings.execute({});
    expect(result).toMatchObject({
      maxResponses: 100,
      openAt: null,
      closeAt: '2030-01-31',
      requireSignIn: true,
      saveProgress: false,
      botProtection: false,
      quiz: { passPercent: 60, showScore: true, showCorrectAnswers: false },
      canEdit: true,
    });
  });

  it('reports defaults for a form without settings', async () => {
    const result = await tools().getFormSettings.execute({});
    expect(result).toMatchObject({ maxResponses: null, closeAt: null, saveProgress: true, quiz: null });
  });
});

describe('proposeSettingsChange (proposal only)', () => {
  it('proposes a response limit and keeps the time window', async () => {
    mockForm({ settings: { submissionLimits: { timeWindow: { enabled: true, endDate: '2030-01-31' } } } });
    const result = await tools().proposeSettingsChange.execute({ maxResponses: 100, rationale: 'cap' });
    expect(result).toEqual({
      type: 'PROPOSE_SETTINGS_CHANGE',
      settings: {
        submissionLimits: {
          maxResponses: { enabled: true, limit: 100 },
          timeWindow: { enabled: true, endDate: '2030-01-31' },
        },
      },
      changes: [{ setting: 'maxResponses', value: 100 }],
      rationale: 'cap',
    });
  });

  it('removes the limit with null, keeping the previous number for the input', async () => {
    mockForm({ settings: { submissionLimits: { maxResponses: { enabled: true, limit: 40 } } } });
    const result = await tools().proposeSettingsChange.execute({ maxResponses: null, rationale: 'r' });
    expect(result.settings.submissionLimits.maxResponses).toEqual({ enabled: false, limit: 40 });
  });

  it('sets a close date and keeps the open date', async () => {
    mockForm({ settings: { submissionLimits: { timeWindow: { enabled: true, startDate: '2029-01-01' } } } });
    const result = await tools().proposeSettingsChange.execute({ closeAt: '2030-06-30', rationale: 'r' });
    expect(result.settings.submissionLimits.timeWindow).toEqual({ enabled: true, startDate: '2029-01-01', endDate: '2030-06-30' });
  });

  it('refuses a close date in the past or before the open date', async () => {
    expect((await tools().proposeSettingsChange.execute({ closeAt: '2001-01-01', rationale: 'r' })).error).toContain('past');
    const result = await tools().proposeSettingsChange.execute({ openAt: '2031-01-01', closeAt: '2030-01-01', rationale: 'r' });
    expect(result.error).toContain('after the open date');
  });

  it('rejects a date that is neither a day nor an ISO date-time', () => {
    const parsed = tools().proposeSettingsChange.inputSchema.safeParse({ closeAt: 'next friday', rationale: 'r' });
    expect(parsed.success).toBe(false);
  });

  it('turns off the time window when both dates are cleared', async () => {
    mockForm({ settings: { submissionLimits: { timeWindow: { enabled: true, endDate: '2030-01-31' } } } });
    const result = await tools().proposeSettingsChange.execute({ closeAt: null, rationale: 'r' });
    expect(result.settings.submissionLimits.timeWindow).toEqual({ enabled: false });
  });

  it('enables quiz grading with the default settings and a pass mark', async () => {
    const result = await tools().proposeSettingsChange.execute({ quizEnabled: true, quizPassPercent: 70, rationale: 'r' });
    expect(result.settings.quiz).toMatchObject({ ...DEFAULT_QUIZ_SETTINGS, passThresholdPercent: 70 });
    expect(result.changes).toEqual([
      { setting: 'quizEnabled', value: true },
      { setting: 'quizPassPercent', value: 70 },
    ]);
  });

  it('refuses quiz options while the quiz is off', async () => {
    const result = await tools().proposeSettingsChange.execute({ quizShowScore: false, rationale: 'r' });
    expect(result.error).toContain('Quiz grading is off');
  });

  it('changes save progress and bot protection', async () => {
    const result = await tools().proposeSettingsChange.execute({ saveProgress: false, botProtection: true, rationale: 'r' });
    expect(result.settings).toEqual({ saveProgress: { enabled: false }, botProtection: { enabled: true } });
  });

  it('lets only the form owner change sign-in', async () => {
    const editor = await tools().proposeSettingsChange.execute({ requireSignIn: true, rationale: 'r' });
    expect(editor.error).toContain('Only the form owner');
    mockForm({ settings: { accessControl: { enabled: false, requireSignIn: false, allowedDomains: ['acme.com'] } } });
    const owner = await tools({ formPermission: 'OWNER' }).proposeSettingsChange.execute({ requireSignIn: true, rationale: 'r' });
    expect(owner.settings.accessControl).toEqual({ enabled: true, requireSignIn: true, allowedDomains: ['acme.com'] });
  });

  it('refuses an empty change', async () => {
    const result = await tools().proposeSettingsChange.execute({ rationale: 'r' });
    expect(result.error).toContain('No setting');
  });

  it('gives callers without edit access a tool that always refuses', async () => {
    const result = await tools({ formPermission: 'VIEWER' }).proposeSettingsChange.execute({ maxResponses: 5, rationale: 'r' });
    expect(result.error).toContain('edit access');
    expect(mocked.form.findUnique).not.toHaveBeenCalled();
  });
});

describe('setThankYouMessage', () => {
  it('returns the op for the builder to apply', async () => {
    const result = await tools().setThankYouMessage.execute({ content: '<h1>Thanks!</h1>' });
    expect(result).toEqual({ type: 'SET_THANK_YOU_MESSAGE', content: '<h1>Thanks!</h1>' });
  });
});
