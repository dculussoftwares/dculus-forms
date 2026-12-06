import { describe, it, expect, vi, beforeEach } from 'vitest';

const checkFormAccess = vi.fn();
vi.mock('../formSharing.js', () => ({
  checkFormAccess: (...a: any[]) => checkFormAccess(...a),
  PermissionLevel: { OWNER: 'OWNER', EDITOR: 'EDITOR', VIEWER: 'VIEWER', NO_ACCESS: 'NO_ACCESS' },
}));
const findUnique = vi.fn();
const update = vi.fn();
vi.mock('../../../repositories/index.js', () => ({
  formRepository: { findUnique: (...a: any[]) => findUnique(...a), update: (...a: any[]) => update(...a) },
}));
const setLiveResults = vi.fn();
const getPublicLiveResults = vi.fn();
const hasFresh = vi.fn(() => false);
const regenerateLiveResults = vi.fn();
const subscribePublic = vi.fn((id: string) => (async function* () { yield { totalResponses: 1, id }; })());
const findFormByLiveResultsToken = vi.fn();
const subscribe = vi.fn((topic: string) => (async function* () { yield { topic }; })());
vi.mock('../../../services/liveInsightsService.js', () => ({
  setLiveResults: (...a: any[]) => setLiveResults(...a),
  getPublicLiveResultsCached: (...a: any[]) => getPublicLiveResults(...a),
  hasFreshPublicLiveResults: (...a: any[]) => (hasFresh as any)(...a),
  regenerateLiveResults: (...a: any[]) => regenerateLiveResults(...a),
  subscribePublicLiveUpdates: (id: string) => subscribePublic(id),
  findFormByLiveResultsToken: (...a: any[]) => findFormByLiveResultsToken(...a),
  liveInsightsPubSub: { subscribe: (t: string) => subscribe(t) },
}));

import { insightsResolvers, PUBLIC_LIVE_LIMITS } from '../insights.js';
import { resetBotRateLimits } from '../../../lib/botRateLimit.js';

const authed = { auth: { user: { id: 'u1' }, session: {}, isAuthenticated: true }, req: { ip: '1.1.1.1' } } as any;
const anon = { auth: { user: null, session: null, isAuthenticated: false }, req: { ip: '2.2.2.2' } } as any;
const validLayout = { version: 1, widgets: [{ id: 'w', kind: 'field', fieldId: 'f', x: 0, y: 0, w: 6, h: 4 }] };

describe('insights resolvers', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetBotRateLimits();
    checkFormAccess.mockResolvedValue({ hasAccess: true, form: { id: 'f1', organizationId: 'o1' } });
  });

  describe('formInsightsLayout', () => {
    it('requires authentication', async () => {
      await expect(insightsResolvers.Query.formInsightsLayout(null, { formId: 'f1' }, anon)).rejects.toThrow();
      expect(checkFormAccess).not.toHaveBeenCalled();
    });
    it('requires VIEWER and returns the stored layout or null', async () => {
      findUnique.mockResolvedValue({ insightsLayout: validLayout });
      expect(await insightsResolvers.Query.formInsightsLayout(null, { formId: 'f1' }, authed)).toEqual(validLayout);
      expect(checkFormAccess).toHaveBeenCalledWith('u1', 'f1', 'VIEWER');
      findUnique.mockResolvedValue({ insightsLayout: null });
      expect(await insightsResolvers.Query.formInsightsLayout(null, { formId: 'f1' }, authed)).toBeNull();
    });
    it('denies without access', async () => {
      checkFormAccess.mockResolvedValue({ hasAccess: false });
      await expect(insightsResolvers.Query.formInsightsLayout(null, { formId: 'f1' }, authed)).rejects.toThrow();
    });
  });

  describe('saveFormInsightsLayout', () => {
    it('requires EDITOR and persists a valid layout', async () => {
      const out = await insightsResolvers.Mutation.saveFormInsightsLayout(null, { formId: 'f1', layout: validLayout }, authed);
      expect(checkFormAccess).toHaveBeenCalledWith('u1', 'f1', 'EDITOR');
      expect(update).toHaveBeenCalledWith({ where: { id: 'f1' }, data: { insightsLayout: validLayout } });
      expect(out).toEqual(validLayout);
    });
    it('rejects an invalid layout without writing', async () => {
      await expect(
        insightsResolvers.Mutation.saveFormInsightsLayout(null, { formId: 'f1', layout: { version: 1, widgets: [{ id: 'x' }] } }, authed)
      ).rejects.toThrow(/Invalid layout/);
      expect(update).not.toHaveBeenCalled();
    });
    it('denies viewers (no write)', async () => {
      checkFormAccess.mockResolvedValue({ hasAccess: false });
      await expect(insightsResolvers.Mutation.saveFormInsightsLayout(null, { formId: 'f1', layout: validLayout }, authed)).rejects.toThrow();
      expect(update).not.toHaveBeenCalled();
    });
  });

  describe('setFormLiveResults', () => {
    it('requires EDITOR and returns the token', async () => {
      setLiveResults.mockResolvedValue('tok');
      expect(await insightsResolvers.Mutation.setFormLiveResults(null, { formId: 'f1', enabled: true }, authed)).toBe('tok');
      expect(checkFormAccess).toHaveBeenCalledWith('u1', 'f1', 'EDITOR');
    });
    it('denies without access and does not touch the token', async () => {
      checkFormAccess.mockResolvedValue({ hasAccess: false });
      await expect(insightsResolvers.Mutation.setFormLiveResults(null, { formId: 'f1', enabled: true }, authed)).rejects.toThrow();
      expect(setLiveResults).not.toHaveBeenCalled();
    });
  });

  describe('publicLiveResults', () => {
    it('needs no auth and is rate limited per IP', async () => {
      getPublicLiveResults.mockResolvedValue({ formTitle: 'x', totalResponses: 0, questions: [] });
      for (let i = 0; i < PUBLIC_LIVE_LIMITS.perIpPerWindow; i++) {
        await insightsResolvers.Query.publicLiveResults(null, { token: `t${i}` }, anon);
      }
      await expect(insightsResolvers.Query.publicLiveResults(null, { token: 'again' }, anon)).rejects.toThrow(/Too many/);
    });
  });

  describe('regenerateFormLiveResults', () => {
    it('requires EDITOR and returns the rotated token', async () => {
      regenerateLiveResults.mockResolvedValue('new-tok');
      expect(await insightsResolvers.Mutation.regenerateFormLiveResults(null, { formId: 'f1' }, authed)).toBe('new-tok');
      expect(checkFormAccess).toHaveBeenCalledWith('u1', 'f1', 'EDITOR');
    });
    it('denies without access and does not rotate', async () => {
      checkFormAccess.mockResolvedValue({ hasAccess: false });
      await expect(insightsResolvers.Mutation.regenerateFormLiveResults(null, { formId: 'f1' }, authed)).rejects.toThrow();
      expect(regenerateLiveResults).not.toHaveBeenCalled();
    });
  });

  describe('publicLiveResults cache-aware limits', () => {
    it('cache hits skip the strict limits and use the higher ceiling', async () => {
      getPublicLiveResults.mockResolvedValue({ formTitle: 'x', totalResponses: 0, questions: [] });
      hasFresh.mockReturnValue(true);
      for (let i = 0; i < PUBLIC_LIVE_LIMITS.perIpPerWindow + 20; i++) {
        await insightsResolvers.Query.publicLiveResults(null, { token: 'same-token' }, anon);
      }
      hasFresh.mockReturnValue(false);
      // The strict bucket was never touched by the cached hits.
      await expect(insightsResolvers.Query.publicLiveResults(null, { token: 'miss' }, anon)).resolves.toBeTruthy();
    });
  });

  describe('subscriptions', () => {
    it('fieldAnalyticsUpdated requires auth + VIEWER', async () => {
      await expect(insightsResolvers.Subscription.fieldAnalyticsUpdated.subscribe(null, { formId: 'f1' }, anon)).rejects.toThrow();
      await insightsResolvers.Subscription.fieldAnalyticsUpdated.subscribe(null, { formId: 'f1' }, authed);
      expect(checkFormAccess).toHaveBeenCalledWith('u1', 'f1', 'VIEWER');
      expect(subscribe).toHaveBeenCalledWith('f1');
    });
    it('fieldAnalyticsUpdated denies users without access', async () => {
      checkFormAccess.mockResolvedValue({ hasAccess: false });
      await expect(insightsResolvers.Subscription.fieldAnalyticsUpdated.subscribe(null, { formId: 'f1' }, authed)).rejects.toThrow();
      expect(subscribe).not.toHaveBeenCalled();
    });
    it('publicLiveResultsUpdated validates the token, subscribes to the form and exposes only the total', async () => {
      findFormByLiveResultsToken.mockResolvedValue(null);
      await expect(insightsResolvers.Subscription.publicLiveResultsUpdated.subscribe(null, { token: 'bad' }, anon)).rejects.toThrow();
      findFormByLiveResultsToken.mockResolvedValue({ id: 'f9' });
      await insightsResolvers.Subscription.publicLiveResultsUpdated.subscribe(null, { token: 'good' }, anon);
      expect(subscribePublic).toHaveBeenCalledWith('f9');
      expect(insightsResolvers.Subscription.publicLiveResultsUpdated.resolve({ totalResponses: 3 })).toEqual({ totalResponses: 3 });
    });
  });
});
