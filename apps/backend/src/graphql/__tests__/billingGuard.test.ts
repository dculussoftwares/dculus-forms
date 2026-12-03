import { afterEach, describe, expect, it, vi } from 'vitest';
import { print } from 'graphql';
import { BILLING_LIST_QUERIES, BILLING_MUTATIONS, guardBillingResolvers } from '../billingGuard.js';
import { typeDefs } from '../schema.js';

const makeResolvers = () => ({
  Query: {
    availablePlans: vi.fn().mockResolvedValue([{ id: 'starter' }]),
    adminPlans: vi.fn().mockResolvedValue([{ id: 'starter' }]),
    forms: vi.fn().mockResolvedValue(['form']),
  },
  Mutation: {
    createCheckoutSession: vi.fn().mockResolvedValue({ url: 'https://checkout' }),
    adminAssignPlan: vi.fn().mockResolvedValue(true),
    createForm: vi.fn().mockResolvedValue({ id: 'f1' }),
  },
});

describe('guardBillingResolvers', () => {
  afterEach(() => {
    delete process.env.DCULUS_EDITION;
  });

  it('cloud: runs the original billing resolvers with the same arguments', async () => {
    const r = makeResolvers();
    const g = guardBillingResolvers(r.Query, r.Mutation);
    await expect(g.Query.availablePlans(null, {}, {})).resolves.toEqual([{ id: 'starter' }]);
    await expect(g.Mutation.createCheckoutSession(null, { planId: 'x' }, {})).resolves.toEqual({
      url: 'https://checkout',
    });
    expect(r.Mutation.createCheckoutSession).toHaveBeenCalledWith(null, { planId: 'x' }, {});
  });

  it('leaves non-billing resolvers untouched', () => {
    const r = makeResolvers();
    const g = guardBillingResolvers(r.Query, r.Mutation);
    expect(g.Query.forms).toBe(r.Query.forms);
    expect(g.Mutation.createForm).toBe(r.Mutation.createForm);
  });

  it('selfhosted: catalogs are empty and billing mutations are refused without reaching Chargebee', () => {
    process.env.DCULUS_EDITION = 'selfhosted';
    const r = makeResolvers();
    const g = guardBillingResolvers(r.Query, r.Mutation);
    expect(g.Query.availablePlans(null, {}, {})).toEqual([]);
    expect(g.Query.adminPlans(null, {}, {})).toEqual([]);
    expect(() => g.Mutation.createCheckoutSession(null, {}, {})).toThrow(/Billing is not available/);
    expect(() => g.Mutation.adminAssignPlan(null, {}, {})).toThrow(/Billing is not available/);
    expect(r.Query.availablePlans).not.toHaveBeenCalled();
    expect(r.Mutation.createCheckoutSession).not.toHaveBeenCalled();
  });

  it('every guarded operation exists in the schema (no silent typos)', () => {
    const sdl = print(typeDefs);
    for (const name of [...BILLING_LIST_QUERIES, ...BILLING_MUTATIONS]) {
      expect(sdl, name).toMatch(new RegExp(`\\b${name}\\s*[(:]`));
    }
  });
});
