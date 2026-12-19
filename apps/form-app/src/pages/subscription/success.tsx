import { useEffect, useRef, useState } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router';
import { useQuery, useMutation } from '@apollo/client/react';
import { Button, Card } from '@dculus/ui';
import { CheckCircle2, Sparkles, TrendingUp, ArrowRight, Info } from 'lucide-react';
import { GET_SUBSCRIPTION, SYNC_CHECKOUT_SESSION } from '../../graphql/subscription';
import { useTranslation } from '../../hooks/useTranslation';
import { usePlanTiers, usePlanLimitLines } from '../../hooks/usePlanTiers';
import { getPlanDisplayName } from '../../lib/planTiers';
import { checkoutCompletion, trackCheckoutCompleted, type CheckoutSyncState } from '../../lib/upgradeAnalytics';

const POLLING_TIMEOUT_MS = 60000;

/**
 * Chargebee's hosted checkout redirects here with ?id=<hostedPageId>. Without it nobody has
 * just paid, so the page must not claim a payment: send the visitor to their subscription settings.
 */
export const CheckoutSuccess = () => {
  const [searchParams] = useSearchParams();
  if (!searchParams.get('id')) return <Navigate to="/settings/subscription" replace />;
  return <CheckoutSuccessContent />;
};

const CheckoutSuccessContent = () => {
  const { t, locale } = useTranslation('checkoutSuccess');
  const { plans: tiers } = usePlanTiers();
  const limitLines = usePlanLimitLines();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [showConfetti, setShowConfetti] = useState(true);
  const [timedOut, setTimedOut] = useState(false);
  const startTimeRef = useRef(Date.now());

  // Fetch subscription to get updated details. notifyOnNetworkStatusChange
  // is explicitly false here: Apollo Client 4 defaults it to true, which
  // would flip `loading` back to true on every poll tick (networkStatus
  // 'poll' counts as loading) and bounce this page between the spinner and
  // the plan card every 3 seconds. We only want `loading` to reflect the
  // initial fetch.
  const { data, loading, stopPolling, refetch } = useQuery(GET_SUBSCRIPTION, {
    pollInterval: 3000, // Poll every 3 seconds for Chargebee webhook to sync
    fetchPolicy: 'network-only',
    notifyOnNetworkStatusChange: false,
  });

  const subscription = data?.activeOrganization?.subscription;

  // Chargebee's hosted-page checkout appends ?id=<hostedPageId>&state=...
  // to this redirect. Chargebee's own docs recommend retrieving that hosted
  // page immediately on redirect rather than relying solely on the webhook,
  // which is asynchronous and — in local development — frequently can't
  // reach the backend at all. This is a best-effort fallback: if it fails or
  // the hosted page hasn't finished processing yet, the poll above still
  // catches the eventual webhook-driven sync.
  const hostedPageId = searchParams.get('id');
  const [syncCheckoutSession] = useMutation(SYNC_CHECKOUT_SESSION);
  // Whether this checkout's hosted page was synced (analytics: only then is the plan shown known
  // to be this checkout's result, not the plan the organization had before).
  const [checkoutSync, setCheckoutSync] = useState<CheckoutSyncState>(hostedPageId ? 'pending' : 'unsynced');
  const hasSyncedRef = useRef(false);
  useEffect(() => {
    if (!hostedPageId || hasSyncedRef.current) return;
    hasSyncedRef.current = true;
    syncCheckoutSession({ variables: { hostedPageId } })
      .then(async (result) => {
        // Refetch right away when the sync landed, instead of leaving the
        // page waiting up to 3s for the next poll tick.
        if (result.data?.syncCheckoutSession?.synced) {
          await refetch();
          setCheckoutSync('synced');
        } else {
          setCheckoutSync('unsynced');
        }
      })
      .catch(() => {
        // Swallow — polling remains the safety net.
        setCheckoutSync('unsynced');
      });
  }, [hostedPageId, syncCheckoutSession, refetch]);

  useEffect(() => {
    // Stop confetti after 3 seconds
    const timer = setTimeout(() => setShowConfetti(false), 3000);
    return () => clearTimeout(timer);
  }, []);

  // The upgrade is confirmed once the plan is paid AND active. The status
  // check matters for enterprise pay-to-activate: planId is already
  // 'enterprise' (status past_due) before checkout, so plan alone can't tell
  // whether the payment webhook has synced yet.
  const upgradeConfirmed =
    !!subscription && subscription.planId !== 'free' && subscription.status === 'active';

  useEffect(() => {
    if (upgradeConfirmed) {
      stopPolling();
    }
  }, [upgradeConfirmed, stopPolling]);

  // Give the payment webhook 60 seconds on a dedicated timer, then show a calm
  // timeout message. A timer is required: poll results only re-render when the
  // data actually changes, so checking elapsed time inside a data-driven
  // effect can never fire while the subscription stays unchanged.
  useEffect(() => {
    if (upgradeConfirmed) return;
    const remaining = POLLING_TIMEOUT_MS - (Date.now() - startTimeRef.current);
    const timer = setTimeout(() => {
      stopPolling();
      setTimedOut(true);
    }, Math.max(remaining, 0));
    return () => clearTimeout(timer);
  }, [upgradeConfirmed, stopPolling]);

  // The first subscription seen on this page. A later change (plan or status) is this checkout
  // landing; an unchanged paid plan may still be the plan from before the checkout.
  const initialSubscriptionKey = useRef<string | null>(null);
  const subscriptionKey = subscription ? `${subscription.planId}|${subscription.status}` : null;
  if (initialSubscriptionKey.current === null && subscriptionKey) initialSubscriptionKey.current = subscriptionKey;
  const reflectsCheckout =
    checkoutSync === 'synced' || (subscriptionKey !== null && subscriptionKey !== initialSubscriptionKey.current);

  // checkout_completed once per visit: when this checkout's plan is confirmed, or when we gave up
  // waiting. `new_plan` is only sent when the plan is known to come from this checkout.
  const completionTracked = useRef(false);
  useEffect(() => {
    if (completionTracked.current) return;
    const completion = checkoutCompletion({
      paidActive: upgradeConfirmed,
      planId: subscription?.planId,
      reflectsCheckout,
      syncState: checkoutSync,
      timedOut,
    });
    if (!completion) return;
    completionTracked.current = true;
    trackCheckoutCompleted(completion);
  }, [upgradeConfirmed, subscription?.planId, reflectsCheckout, checkoutSync, timedOut]);

  // Stop polling on unmount only — a cleanup keyed on subscription changes
  // would cancel polling on the first poll result, before activation is seen.
  useEffect(() => () => stopPolling(), [stopPolling]);

  const getPlanInfo = (planId: string) => {
    const plans: Record<
      string,
      {
        name: string;
        icon: any;
        gradient: string;
        color: string;
        features: string[];
      }
    > = {
      enterprise: {
        name: t('plans.enterprise.name'),
        icon: Sparkles,
        gradient: 'from-slate-700 to-slate-900',
        color: 'slate',
        features: [
          t('plans.enterprise.features.customLimits'),
          t('plans.enterprise.features.negotiatedPricing'),
          t('plans.enterprise.features.prioritySupport'),
        ],
      },
    };

    // Any catalog plan (ids/limits live in Chargebee): name and limit lines come from the catalog.
    const catalogPlan = tiers.find((p) => p.id === planId);
    return (
      plans[planId] || {
        name: getPlanDisplayName(tiers, planId),
        icon: TrendingUp,
        gradient: 'from-blue-500 to-blue-600',
        color: 'blue',
        features: limitLines(catalogPlan?.features),
      }
    );
  };

  const planInfo = subscription ? getPlanInfo(subscription.planId) : null;
  const Icon = planInfo?.icon || TrendingUp;

  // A poll result may confirm the upgrade just after the timeout fires —
  // prefer showing success over the stale timeout message.
  if (timedOut && !upgradeConfirmed) {
    return (
      <div className="min-h-screen bg-background dark:bg-gray-900 flex items-center justify-center p-4">
        <Card className="max-w-md w-full p-8">
          <div className="flex justify-center mb-6">
            <div className="bg-blue-50 dark:bg-blue-900/20 p-4 rounded-full">
              <Info className="h-10 w-10 text-blue-600 dark:text-blue-400" />
            </div>
          </div>
          <p className="text-center text-foreground dark:text-gray-300 mb-6">
            {t('timeout.message')}
          </p>
          <div className="flex flex-col sm:flex-row gap-3">
            <Button
              onClick={() => navigate('/settings/subscription')}
              className="flex-1"
              variant="default"
            >
              {t('timeout.goToSettings')}
              <ArrowRight className="ml-2 h-4 w-4" />
            </Button>
            <Button
              onClick={() => navigate('/dashboard')}
              variant="outline"
              className="flex-1"
            >
              {t('buttons.goToDashboard')}
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  // "Payment Successful" is only shown once the subscription really is paid and active;
  // until then (or on a failed sync) the visitor sees the waiting state, then the timeout notice.
  if (loading || !upgradeConfirmed) {
    return (
      <div className="min-h-screen bg-background dark:bg-gray-900 flex items-center justify-center">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600 mx-auto mb-4"></div>
          <p className="text-foreground dark:text-gray-400">{t('loading.message')}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background dark:bg-gray-900 flex items-center justify-center p-4">
      {/* Confetti Effect (simple CSS animation) */}
      {showConfetti && (
        <div className="fixed inset-0 pointer-events-none overflow-hidden">
          {[...Array(50)].map((_, i) => (
            <div
              key={i}
              className="absolute w-2 h-2 bg-gradient-to-br from-blue-500 to-purple-500 rounded-full animate-fall"
              style={{
                left: `${Math.random() * 100}%`,
                animationDelay: `${Math.random() * 2}s`,
                animationDuration: `${2 + Math.random() * 3}s`,
              }}
            />
          ))}
        </div>
      )}

      <Card className="max-w-2xl w-full p-8">
        {/* Success Icon */}
        <div className="flex justify-center mb-6">
          <div className="relative">
            <div className="absolute inset-0 bg-primary rounded-full animate-ping opacity-25"></div>
            <div className="relative bg-primary/10 dark:bg-primary/20 rounded-full p-4">
              <CheckCircle2 className="h-16 w-16 text-primary" />
            </div>
          </div>
        </div>

        {/* Success Message */}
        <div className="text-center mb-8">
          <h1 className="text-3xl font-bold mb-2">{t('title')}</h1>
          <p className="text-foreground dark:text-gray-400">{t('subtitle')}</p>
        </div>

        {/* Plan Details */}
        {planInfo && subscription && (
          <div className="mb-8">
            <div
              className={`bg-gradient-to-br ${planInfo.gradient} rounded-lg p-6 text-white mb-6`}
            >
              <div className="flex items-center gap-3 mb-4">
                <div className="bg-white bg-opacity-20 rounded-lg p-3">
                  <Icon className="h-8 w-8" />
                </div>
                <div>
                  <h2 className="text-2xl font-bold">{planInfo.name}</h2>
                  <p className="text-white text-opacity-90">{t('planDetails.activated')}</p>
                </div>
              </div>

              {/* Features */}
              <div className="space-y-2">
                {planInfo.features.map((feature, index) => (
                  <div key={index} className="flex items-center gap-2">
                    <CheckCircle2 className="h-5 w-5 text-white" />
                    <span className="text-sm">{feature}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Usage Limits */}
            <div className="grid grid-cols-2 gap-4 mb-6">
              <div className="bg-background dark:bg-gray-800 rounded-lg p-4">
                <div className="text-sm text-foreground dark:text-gray-400 mb-1">
                  {t('usage.views')}
                </div>
                <div className="text-2xl font-bold">
                  {subscription.viewsLimit ? subscription.viewsLimit.toLocaleString() : t('usage.unlimited')}
                </div>
              </div>
              <div className="bg-background dark:bg-gray-800 rounded-lg p-4">
                <div className="text-sm text-foreground dark:text-gray-400 mb-1">
                  {t('usage.submissions')}
                </div>
                <div className="text-2xl font-bold">
                  {subscription.submissionsLimit
                    ? subscription.submissionsLimit.toLocaleString()
                    : t('usage.unlimited')}
                </div>
              </div>
            </div>

            {/* Billing Period */}
            <div className="bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 rounded-lg p-4">
              <p className="text-sm text-blue-800 dark:text-blue-200">
                <strong>{t('billing.nextBilling')}</strong>{' '}
                {new Date(Number(subscription.currentPeriodEnd)).toLocaleDateString(locale, {
                  month: 'long',
                  day: 'numeric',
                  year: 'numeric',
                })}
              </p>
            </div>
          </div>
        )}

        {/* Action Buttons */}
        <div className="flex flex-col sm:flex-row gap-3">
          <Button
            onClick={() => navigate('/dashboard')}
            className="flex-1"
            variant="default"
          >
            {t('buttons.goToDashboard')}
            <ArrowRight className="ml-2 h-4 w-4" />
          </Button>
          <Button
            onClick={() => navigate('/settings/subscription')}
            variant="outline"
            className="flex-1"
          >
            {t('buttons.viewSubscription')}
          </Button>
        </div>

        {/* Additional Info */}
        <div className="mt-6 p-4 bg-background dark:bg-gray-800 rounded-lg">
          <p className="text-sm text-foreground dark:text-gray-400 text-center">
            {t('footer.receiptEmail')}
          </p>
        </div>
      </Card>

      {/* CSS for confetti animation */}
      <style>{`
        @keyframes fall {
          to {
            transform: translateY(100vh) rotate(360deg);
          }
        }
        .animate-fall {
          animation: fall linear forwards;
        }
      `}</style>
    </div>
  );
};
