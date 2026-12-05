import { describe, it, expect } from 'vitest';
import {
  countSchemaFields,
  deriveFormCreationSource,
  describeAutomationGraph,
  describeChargebeeEvent,
  describePlanChange,
  hoursBetween,
  planRank,
  signupMethodFromAuthPath,
  usageThresholdCrossed,
  type SubscriptionSyncResult,
} from '../productAnalyticsEvents.js';

describe('signupMethodFromAuthPath', () => {
  it.each([
    ['/sign-up/email', undefined, 'email'],
    ['/sign-in/email-otp', undefined, 'email_otp'],
    ['/magic-link/verify', undefined, 'magic_link'],
    ['/callback/:id', { id: 'google' }, 'google'],
    ['/callback/microsoft', undefined, 'microsoft'],
    ['/one-tap/callback', undefined, 'google'],
    ['/admin/create-user', undefined, 'admin'],
    ['/callback/github', undefined, 'other'],
    ['/something', undefined, 'other'],
    [undefined, undefined, 'other'],
  ])('%s → %s', (path, params, expected) => {
    expect(signupMethodFromAuthPath(path as string | undefined, params as Record<string, unknown> | undefined)).toBe(expected);
  });
});

describe('plans', () => {
  it('ranks known plans and ignores unknown ones', () => {
    expect(planRank('free')).toBe(0);
    expect(planRank('Enterprise')).toBe(3);
    expect(planRank('pro-plus')).toBeUndefined();
    expect(planRank(null)).toBeUndefined();
  });

  it.each([
    ['free', 'starter', 'started'],
    [null, 'advanced', 'started'],
    [null, 'free', null],
    ['free', 'pro-plus', 'started'],
    ['starter', 'advanced', 'upgraded'],
    ['advanced', 'enterprise', 'upgraded'],
    ['advanced', 'starter', 'downgraded'],
    ['starter', 'free', 'downgraded'],
    ['starter', 'starter', null],
    ['starter', 'pro-plus', null],
    ['starter', null, null],
  ])('%s → %s is %s', (before, after, expected) => {
    expect(describePlanChange(before, after)).toBe(expected);
  });
});

describe('usageThresholdCrossed', () => {
  it('fires once when crossing 80% and once when reaching the limit', () => {
    expect(usageThresholdCrossed(78, 79, 100)).toBeNull();
    expect(usageThresholdCrossed(79, 80, 100)).toBe(80);
    expect(usageThresholdCrossed(80, 81, 100)).toBeNull();
    expect(usageThresholdCrossed(99, 100, 100)).toBe(100);
    expect(usageThresholdCrossed(100, 101, 100)).toBeNull();
  });

  it('reports the highest threshold when one step crosses both', () => {
    expect(usageThresholdCrossed(10, 150, 100)).toBe(100);
  });

  it('handles fractional marks', () => {
    expect(usageThresholdCrossed(7, 8, 9)).toBe(80); // 80% of 9 = 7.2
    expect(usageThresholdCrossed(6, 7, 9)).toBeNull();
  });

  it('never fires for unlimited or zero limits', () => {
    expect(usageThresholdCrossed(0, 1000, null)).toBeNull();
    expect(usageThresholdCrossed(0, 1000, undefined)).toBeNull();
    expect(usageThresholdCrossed(0, 1, 0)).toBeNull();
  });
});

describe('form creation', () => {
  it('counts fields across pages', () => {
    expect(countSchemaFields({ pages: [{ fields: [1, 2] }, { fields: [3] }, {}] })).toBe(3);
    expect(countSchemaFields(null)).toBe(0);
    expect(countSchemaFields({ pages: 'x' })).toBe(0);
  });

  it('derives the source', () => {
    expect(deriveFormCreationSource({ hasTemplateId: true, quizEnabled: true, fieldCount: 3 })).toBe('template');
    expect(deriveFormCreationSource({ hasTemplateId: false, quizEnabled: true, fieldCount: 3 })).toBe('quiz');
    expect(deriveFormCreationSource({ hasTemplateId: false, fieldCount: 0 })).toBe('blank');
    expect(deriveFormCreationSource({ hasTemplateId: false, fieldCount: 4 })).toBe('ai');
  });
});

describe('describeAutomationGraph', () => {
  it('counts nodes and lists distinct action types', () => {
    const graph = {
      nodes: [
        { type: 'trigger' },
        { type: 'action', data: { actionType: 'webhook' } },
        { type: 'action', data: { actionType: 'email' } },
        { type: 'action', data: { actionType: 'email' } },
        { type: 'action', data: {} },
        { type: 'end' },
      ],
    };
    expect(describeAutomationGraph(graph)).toEqual({ node_count: 6, action_count: 4, action_types: 'email,webhook' });
  });

  it('tolerates a malformed graph', () => {
    expect(describeAutomationGraph(null)).toEqual({ node_count: 0, action_count: 0, action_types: '' });
  });
});

describe('describeChargebeeEvent', () => {
  const subscription = {
    id: 'sub_1',
    customer_id: 'org_o1',
    currency_code: 'INR',
    mrr: 49900,
    subscription_items: [{ item_type: 'plan', item_id: 'starter', item_price_id: 'starter-inr-monthly' }],
  };
  const sync = (over: Partial<SubscriptionSyncResult> = {}): SubscriptionSyncResult => ({
    organizationId: 'o1',
    previousPlanId: 'free',
    previousStatus: 'active',
    planId: 'starter',
    status: 'active',
    ...over,
  });
  const names = (events: ReturnType<typeof describeChargebeeEvent>) => events.map((e) => e.name);

  it('reports a new paid subscription with mrr', () => {
    const [event] = describeChargebeeEvent({ event_type: 'subscription_created', content: { subscription } }, sync());
    expect(event).toEqual({
      name: 'subscription_started',
      properties: expect.objectContaining({
        organization_id: 'o1',
        plan: 'starter',
        previous_plan: 'free',
        period: 'monthly',
        currency: 'INR',
        mrr: 499,
        mrr_delta: 499,
      }),
    });
  });

  it('reports upgrades and downgrades by plan rank', () => {
    const changed = { event_type: 'subscription_changed', content: { subscription } };
    expect(names(describeChargebeeEvent(changed, sync({ previousPlanId: 'starter', planId: 'advanced' })))).toEqual([
      'subscription_upgraded',
    ]);
    expect(names(describeChargebeeEvent(changed, sync({ previousPlanId: 'advanced', planId: 'starter' })))).toEqual([
      'subscription_downgraded',
    ]);
    expect(describeChargebeeEvent(changed, sync({ previousPlanId: 'starter', planId: 'starter' }))).toEqual([]);
  });

  it('ignores lifecycle events the sync did not apply', () => {
    expect(describeChargebeeEvent({ event_type: 'subscription_changed', content: { subscription } }, undefined)).toEqual([]);
  });

  it('reports scheduled and final cancellations, and reactivations', () => {
    const scheduled = describeChargebeeEvent(
      { event_type: 'subscription_cancellation_scheduled', content: { subscription } },
      sync({ previousPlanId: 'starter' })
    );
    expect(scheduled[0]).toMatchObject({ name: 'subscription_cancelled', properties: { cancel_type: 'scheduled' } });

    const ended = describeChargebeeEvent(
      { event_type: 'subscription_cancelled', content: { subscription } },
      sync({ previousPlanId: 'starter', status: 'cancelled' })
    );
    expect(ended[0]).toMatchObject({ name: 'subscription_cancelled', properties: { cancel_type: 'ended' } });

    expect(
      describeChargebeeEvent(
        { event_type: 'subscription_deleted', content: { subscription } },
        sync({ previousPlanId: 'starter', previousStatus: 'cancelled', status: 'cancelled' })
      )
    ).toEqual([]);

    expect(
      names(
        describeChargebeeEvent(
          { event_type: 'subscription_scheduled_cancellation_removed', content: { subscription } },
          sync({ previousPlanId: 'starter' })
        )
      )
    ).toEqual(['subscription_reactivated']);
  });

  it('reports a payment in major units with the OpenPanel revenue property in minor units', () => {
    const [event] = describeChargebeeEvent(
      { event_type: 'payment_succeeded', content: { subscription, transaction: { amount: 49900, currency_code: 'INR' } } },
      undefined
    );
    expect(event.name).toBe('payment_succeeded');
    expect(event.properties).toMatchObject({ organization_id: 'o1', amount: 499, currency: 'INR', __revenue: 49900, plan: 'starter' });
  });

  it('reports a plan change applied by payment_succeeded alongside the payment', () => {
    const events = describeChargebeeEvent(
      { event_type: 'payment_succeeded', content: { subscription, transaction: { amount: 49900 } } },
      sync({ previousPlanId: 'starter', planId: 'advanced' })
    );
    expect(names(events)).toEqual(['payment_succeeded', 'subscription_upgraded']);
    expect(events[1].properties).toMatchObject({ plan: 'advanced', previous_plan: 'starter' });
    expect(
      names(
        describeChargebeeEvent(
          { event_type: 'payment_succeeded', content: { subscription, transaction: { amount: 49900 } } },
          sync({ previousPlanId: 'starter', planId: 'starter' })
        )
      )
    ).toEqual(['payment_succeeded']);
  });

  it('falls back to item_price_id for the plan when item_id is missing', () => {
    const [event] = describeChargebeeEvent(
      {
        event_type: 'payment_failed',
        content: {
          subscription: { customer_id: 'org_o1', subscription_items: [{ item_price_id: 'Pro-Plus-USD-Monthly' }] },
          transaction: { amount: 100 },
        },
      },
      undefined
    );
    expect(event.properties).toMatchObject({ plan: 'pro-plus', period: 'monthly' });
  });

  it('skips zero-amount payments', () => {
    expect(
      describeChargebeeEvent({ event_type: 'payment_succeeded', content: { subscription, transaction: { amount: 0 } } }, undefined)
    ).toEqual([]);
  });

  it('reports failed payments with the dunning attempt', () => {
    const [event] = describeChargebeeEvent(
      {
        event_type: 'payment_failed',
        content: { subscription, transaction: { amount: 49900 }, invoice: { dunning_attempts: [{}, {}] } },
      },
      undefined
    );
    expect(event).toMatchObject({ name: 'payment_failed', properties: { amount: 499, attempt: 2 } });
  });

  it('reports refunds and finds the org on the transaction', () => {
    const [event] = describeChargebeeEvent(
      { event_type: 'payment_refunded', content: { transaction: { amount: 1000, currency_code: 'USD', customer_id: 'org_o9' } } },
      undefined
    );
    expect(event).toMatchObject({ name: 'refund_issued', properties: { organization_id: 'o9', amount: 10, currency: 'USD' } });
    expect(describeChargebeeEvent({ event_type: 'payment_refunded', content: {} }, undefined)).toEqual([]);
  });

  it('does not count a refund that has only been initiated', () => {
    expect(
      describeChargebeeEvent(
        { event_type: 'refund_initiated', content: { transaction: { amount: 1000, customer_id: 'org_o9' } } },
        undefined
      )
    ).toEqual([]);
  });

  it('ignores unrelated events', () => {
    expect(describeChargebeeEvent({ event_type: 'customer_changed', content: {} }, undefined)).toEqual([]);
    expect(describeChargebeeEvent(null, undefined)).toEqual([]);
  });
});

describe('hoursBetween', () => {
  it('returns whole, non-negative hours', () => {
    expect(hoursBetween(new Date('2026-01-01T00:00:00Z'), new Date('2026-01-01T05:59:00Z'))).toBe(5);
    expect(hoursBetween(new Date('2026-01-02T00:00:00Z'), new Date('2026-01-01T00:00:00Z'))).toBe(0);
  });
});
