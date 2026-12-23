import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { useQuery, useMutation } from '@apollo/client/react';
import { Button, toastSuccess, toastError } from '@dculus/ui';
import {
  Check,
  Zap,
  TrendingUp,
  Sparkles,
  Building2,
  ArrowRight,
  HelpCircle,
} from 'lucide-react';
import { GET_AVAILABLE_PLANS, CREATE_CHECKOUT_SESSION } from '../graphql/subscription';
import { useAuthContext } from '../contexts/AuthContext';
import { useTranslation } from '../hooks/useTranslation';
import { usePlanLimitLines } from '../hooks/usePlanTiers';
import { sortPlansByTier, getRecommendedPlanId, type CatalogPlan } from '../lib/planTiers';
import { pricingSourceFromSearch, trackCheckoutStarted, trackPricingViewed } from '../lib/upgradeAnalytics';

type BillingCycle = 'monthly' | 'yearly';
type Currency = 'USD' | 'INR';

export const Pricing = () => {
  const { t } = useTranslation('pricing');
  const navigate = useNavigate();
  const location = useLocation();
  const { user, activeOrganization, isAnalyticsReady } = useAuthContext();

  // Once per visit; `?source=` says which link brought the visitor here. Waits for the session
  // (and, when signed in, the organization and plan) so the event carries organization_id/plan.
  const pricingViewTracked = useRef(false);
  useEffect(() => {
    if (pricingViewTracked.current || !isAnalyticsReady) return;
    pricingViewTracked.current = true;
    trackPricingViewed(pricingSourceFromSearch(location.search), 'pricing_page');
  }, [isAnalyticsReady, location.search]);
  // The backend only lets organization owners start checkout
  const canManageBilling =
    activeOrganization?.members?.find((m: any) => m.user.id === user?.id)?.role === 'owner';
  const [billingCycle, setBillingCycle] = useState<BillingCycle>('monthly');
  const [currency, setCurrency] = useState<Currency>('USD');

  const { data, loading } = useQuery(GET_AVAILABLE_PLANS);
  const [createCheckoutSession, { loading: checkoutLoading }] =
    useMutation(CREATE_CHECKOUT_SESSION);

  const plans = data?.availablePlans || [];
  const limitLines = usePlanLimitLines();

  /* Typeform field-icon palette for plan tiers — assigned by tier position, never by plan id,
     because plans are defined in Chargebee and can be added/renamed without a deploy. */
  const TIER_STYLES = [
    { icon: Zap, iconBg: 'var(--tf-icon-gray)', iconColor: 'var(--tf-text)' },
    { icon: TrendingUp, iconBg: 'var(--tf-icon-teal)', iconColor: 'var(--tf-green)' },
    { icon: Sparkles, iconBg: 'var(--tf-icon-lavender)', iconColor: '#5c2e6b' },
  ];
  // `enterprise` is admin-assigned and has its own card below, so it is never a self-serve tier
  const tiers = sortPlansByTier((plans as CatalogPlan[]).filter((plan) => plan.id !== 'enterprise'));
  const recommendedPlanId = getRecommendedPlanId(tiers);
  const planConfig: Record<string, { icon: any; iconBg: string; iconColor: string; tagline: string; features: string[]; recommended?: boolean }> =
    Object.fromEntries(
      tiers.map((plan, index) => {
        const isFree = plan.id === 'free';
        const isTop = index === tiers.length - 1 && !isFree;
        const style = TIER_STYLES[Math.min(index, TIER_STYLES.length - 1)];
        return [
          plan.id,
          {
            ...style,
            // No generic fallback for paid plans: the same line under every tier says nothing
            tagline: plan.description || (isFree ? t('plans.taglineFree') : ''),
            // Limits come straight from the Chargebee entitlements so the page can't drift from billing.
            features: [
              ...limitLines(plan.features),
              t('plans.common.forms'),
              t('plans.common.collaboration'),
              isFree ? t('plans.common.analyticsBasic') : t('plans.common.analyticsAdvanced'),
              isFree
                ? t('plans.common.supportCommunity')
                : isTop
                  ? t('plans.common.supportPriority')
                  : t('plans.common.supportEmail'),
            ],
            recommended: plan.id === recommendedPlanId,
          },
        ];
      })
    );

  const getPriceForPlan = (planId: string) => {
    const plan = plans.find((p: any) => p.id === planId);
    if (!plan) return null;

    const period = billingCycle === 'monthly' ? 'month' : 'year';
    const price = plan.prices.find(
      (p: any) => p.currency === currency && p.period === period
    );

    return price;
  };

  const formatPrice = (amount: number, curr: string) => {
    const symbol = curr === 'USD' ? '$' : '₹';
    return `${symbol}${amount.toFixed(2)}`;
  };

  const getMonthlyEquivalent = (amount: number, period: string) => {
    if (period === 'month') return amount;
    return (amount / 12).toFixed(2);
  };

  const handleGetStarted = async (planId: string) => {
    if (!user) {
      // Redirect to signup
      navigate('/signup?redirect=/pricing');
      return;
    }

    if (planId === 'free') {
      navigate('/dashboard');
      return;
    }

    if (!canManageBilling) {
      toastError(t('buttons.ownerOnly'));
      return;
    }

    const price = getPriceForPlan(planId);
    if (!price) {
      toastError(t('messages.priceNotFound.title'), t('messages.priceNotFound.message'));
      return;
    }

    try {
      const { data } = await createCheckoutSession({
        variables: { itemPriceId: price.id },
      });

      if (data?.createCheckoutSession?.url) {
        trackCheckoutStarted({ kind: 'plan', surface: 'pricing_page', plan: planId, period: billingCycle, currency });
        window.location.href = data.createCheckoutSession.url;
        toastSuccess(t('messages.redirecting.title'), t('messages.redirecting.message'));
      }
    } catch (error: any) {
      toastError(t('messages.error.title'), error.message);
    }
  };

  return (
    <main className="min-h-screen" style={{ backgroundColor: 'var(--tf-faint)' }}>
      {/* ── Hero ── */}
      <div className="pt-14 pb-10 px-6 text-center">
        <h1 className="text-4xl font-light mb-3 tracking-tight text-primary">
          {t('hero.title')}
        </h1>
        <p className="text-base mb-10 text-muted-foreground">
          {t('hero.subtitle')}
        </p>

        {/* Controls — Typeform ghost toggle group */}
        <div className="flex flex-col sm:flex-row gap-3 justify-center">
          {/* Billing toggle */}
          <div className="flex rounded-lg overflow-hidden" style={{ border: '1px solid var(--tf-border-strong)' }}>
            {(['monthly', 'yearly'] as BillingCycle[]).map((cycle) => (
              <Button key={cycle} onClick={() => setBillingCycle(cycle)}
                variant={billingCycle === cycle ? 'default' : 'ghost'}
                className="flex items-center gap-1.5 h-8 px-4 text-xs font-medium rounded-none"
              >
                {cycle === 'monthly' ? t('billing.monthly') : t('billing.yearly')}
                {cycle === 'yearly' && billingCycle !== 'yearly' && (
                  <span className="px-1.5 py-0.5 rounded-full text-[10px]" style={{ backgroundColor: 'var(--tf-icon-teal)', color: '#0f5c4f' }}>
                    {t('billing.savePercent')}
                  </span>
                )}
              </Button>
            ))}
          </div>

          {/* Currency toggle */}
          <div className="flex rounded-lg overflow-hidden" style={{ border: '1px solid var(--tf-border-strong)' }}>
            {(['USD', 'INR'] as Currency[]).map((curr) => (
              <Button key={curr} onClick={() => setCurrency(curr)}
                variant={currency === curr ? 'default' : 'ghost'}
                className="h-8 px-4 text-xs font-medium rounded-none"
              >
                {curr === 'USD' ? t('billing.usd') : t('billing.inr')}
              </Button>
            ))}
          </div>
        </div>
      </div>

      {/* ── Plans ── */}
      <div className="px-6 pb-14 max-w-6xl mx-auto">
        {loading ? (
          <div className="text-center py-14">
            <div className="w-8 h-8 rounded-full border-2 animate-spin mx-auto mb-3" style={{ borderColor: 'var(--tf-border-strong)', borderTopColor: 'var(--tf-dark)' }} />
            <p className="text-xs text-muted-foreground">{t('loading.plans')}</p>
          </div>
        ) : (
          <div className={`grid md:grid-cols-2 gap-5 ${tiers.length + 1 > 4 ? 'lg:grid-cols-3' : 'lg:grid-cols-4'}`}>
            {tiers.map((plan: any) => {
              const config = planConfig[plan.id];
              if (!config) return null;
              const price = getPriceForPlan(plan.id);
              const Icon = config.icon;
              const isRecommended = config.recommended;

              return (
                <div
                  key={plan.id}
                  className="relative rounded-xl bg-white p-7 flex flex-col transition-all duration-200"
                  style={{
                    border: isRecommended ? '2px solid #3c323e' : '1px solid var(--tf-border-medium)',
                    boxShadow: isRecommended ? '0 4px 24px rgba(60,50,62,0.12)' : '0 1px 4px var(--tf-overlay)',
                  }}
                >
                  {/* Recommended badge — Typeform pill style */}
                  {isRecommended && (
                    <div className="absolute -top-3.5 left-1/2 -translate-x-1/2">
                      <span className="px-3 py-1 rounded-full text-xs font-medium text-white" style={{ backgroundColor: 'var(--tf-dark)' }}>
                        {t('plans.recommended')}
                      </span>
                    </div>
                  )}

                  {/* Icon + name */}
                  <div className="flex flex-col items-center mb-6 text-center">
                    <div className="w-12 h-12 rounded-xl flex items-center justify-center mb-3" style={{ backgroundColor: config.iconBg }}>
                      <Icon className="h-6 w-6" style={{ color: config.iconColor }} />
                    </div>
                    <h2 className="text-lg font-semibold text-primary">{plan.name}</h2>
                    {config.tagline && <p className="text-xs mt-0.5 text-muted-foreground">{config.tagline}</p>}
                  </div>

                  {/* Price — Typeform light weight */}
                  {plan.id === 'free' ? (
                    <div className="text-center mb-7">
                      <div className="text-4xl font-light text-primary">{t('plans.free.price')}</div>
                      <div className="text-xs mt-1 text-muted-foreground">{t('plans.free.forever')}</div>
                    </div>
                  ) : price ? (
                    <div className="text-center mb-7">
                      <div className="flex items-baseline justify-center gap-1">
                        <span className="text-4xl font-light text-primary">{formatPrice(price.amount, currency)}</span>
                        <span className="text-xs text-muted-foreground">{billingCycle === 'monthly' ? t('billing.perMonth') : t('billing.perYear')}</span>
                      </div>
                      {billingCycle === 'yearly' && (
                        <div className="text-xs mt-1 text-muted-foreground">
                          {currency === 'USD' ? '$' : '₹'}{getMonthlyEquivalent(price.amount, 'year')}{t('billing.billedAnnually')}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="text-center mb-7 text-sm text-muted-foreground">{t('plans.priceNotAvailable')}</div>
                  )}

                  {/* Features — Typeform simple ticks */}
                  <div className="space-y-2.5 mb-7 flex-1">
                    {config.features.map((feature, i) => (
                      <div key={i} className="flex items-start gap-2.5">
                        <Check className="h-4 w-4 shrink-0 mt-0.5 text-[var(--tf-green)]" />
                        <span className="text-xs text-foreground">{feature}</span>
                      </div>
                    ))}
                  </div>

                  {/* CTA button — Typeform dark aubergine */}
                  {/* A paid plan with no price for this currency/cycle cannot be checked out, so it is
                      shown as "Contact sales" rather than an Upgrade button that would only fail */}
                  <Button
                    onClick={() =>
                      plan.id !== 'free' && !price
                        ? (window.location.href = 'mailto:support@dculus.com?subject=Plan%20inquiry')
                        : handleGetStarted(plan.id)
                    }
                    disabled={checkoutLoading || (plan.id !== 'free' && !!price && !!user && !canManageBilling)}
                    title={plan.id !== 'free' && !!price && !!user && !canManageBilling ? t('buttons.ownerOnly') : undefined}
                    className="w-full h-9 flex items-center justify-center gap-1.5"
                  >
                    {checkoutLoading
                      ? t('buttons.processing')
                      : plan.id === 'free'
                        ? t('buttons.getStarted')
                        : price
                          ? t('buttons.upgradeTo', { values: { planName: plan.name } })
                          : t('buttons.contactSales')}
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Button>
                </div>
              );
            })}

            {/* Enterprise — admin-assisted negotiated deals, no self-serve checkout */}
            <div
              className="relative rounded-xl bg-white p-7 flex flex-col transition-all duration-200"
              style={{ border: '1px solid var(--tf-border-medium)', boxShadow: '0 1px 4px var(--tf-overlay)' }}
            >
              <div className="flex flex-col items-center mb-6 text-center">
                <div className="w-12 h-12 rounded-xl flex items-center justify-center mb-3" style={{ backgroundColor: 'var(--tf-icon-salmon)' }}>
                  <Building2 className="h-6 w-6" style={{ color: '#9d174d' }} />
                </div>
                <h2 className="text-lg font-semibold text-primary">{t('plans.enterprise.name')}</h2>
                <p className="text-xs mt-0.5 text-muted-foreground">{t('plans.enterprise.tagline')}</p>
              </div>

              <div className="text-center mb-7 text-2xl font-light text-primary">
                {t('plans.enterprise.priceLabel')}
              </div>

              <div className="space-y-2.5 mb-7 flex-1">
                {[
                  t('plans.enterprise.features.limits'),
                  t('plans.enterprise.features.aiCredits'),
                  t('plans.enterprise.features.pricing'),
                  t('plans.enterprise.features.support'),
                ].map((feature, i) => (
                  <div key={i} className="flex items-start gap-2.5">
                    <Check className="h-4 w-4 shrink-0 mt-0.5 text-[var(--tf-green)]" />
                    <span className="text-xs text-foreground">{feature}</span>
                  </div>
                ))}
              </div>

              <Button
                onClick={() => {
                  window.location.href = 'mailto:support@dculus.com?subject=Enterprise%20plan%20inquiry';
                }}
                variant="outline"
                className="w-full h-9 flex items-center justify-center gap-1.5"
              >
                {t('buttons.contactSales')}
                <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>
        )}
        {!loading && (
          <p className="mt-5 text-center text-xs text-muted-foreground">{t('popupNote')}</p>
        )}
      </div>

      {/* ── FAQ ── */}
      <div className="px-6 pb-16 max-w-3xl mx-auto">
        <h2 className="text-2xl font-light text-center mb-7 text-primary">{t('faq.title')}</h2>
        <div className="space-y-3">
          {[
            { question: t('faq.items.changePlans.question'), answer: t('faq.items.changePlans.answer') },
            { question: t('faq.items.cancelAnytime.question'), answer: t('faq.items.cancelAnytime.answer') },
            { question: t('faq.items.paymentMethods.question'), answer: t('faq.items.paymentMethods.answer') },
            { question: t('faq.items.freeForever.question'), answer: t('faq.items.freeForever.answer') },
          ].map((faq, i) => (
            <div key={i} className="rounded-xl bg-white p-5" style={{ border: '1px solid var(--tf-border-medium)', boxShadow: '0 1px 4px var(--tf-overlay)' }}>
              <div className="flex items-start gap-3">
                <HelpCircle className="h-4 w-4 shrink-0 mt-0.5 text-muted-foreground" />
                <div>
                  <h3 className="text-sm font-medium mb-1 text-primary">{faq.question}</h3>
                  <p className="text-xs leading-relaxed text-muted-foreground">{faq.answer}</p>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* ── CTA ── */}
      <div className="px-6 pb-16 max-w-3xl mx-auto">
        <div className="rounded-xl p-10 text-center text-white" style={{ backgroundColor: 'var(--tf-darkest)' }}>
          <h2 className="text-2xl font-light mb-3">{t('cta.title')}</h2>
          <p className="text-sm mb-7 text-[rgba(255,255,255,0.70)]">{t('cta.subtitle')}</p>
          <Button
            onClick={() => (user ? navigate('/dashboard') : navigate('/signup'))}
            variant="outline"
            className="inline-flex items-center gap-2 h-10 px-7"
          >
            {user ? t('cta.buttons.goToDashboard') : t('cta.buttons.getStartedFree')}
            <ArrowRight className="h-4 w-4" />
          </Button>
        </div>
      </div>
    </main>
  );
};
