# Product analytics tracking plan (OpenPanel)

Product analytics go to a self-hosted OpenPanel instance. They are separate from the in-app form
analytics (`FormViewAnalytics`, `FormSubmissionAnalytics`) that customers see.

- **Backend** (`apps/backend/src/lib/productAnalytics.ts`): `trackServerEvent` (fire-and-forget),
  `trackServerEventDeferred` (properties that need a query; the builder only runs when analytics is
  enabled and never on the request's await chain), `sendServerEvent` (awaitable, never rejects; used by
  the daily snapshot). Org-scoped helpers that add `organization_id` and `plan` live in
  `apps/backend/src/lib/productAnalyticsContext.ts` (`trackOrgEvent`, `trackFormEvent`). Pure property
  builders live in `apps/backend/src/lib/productAnalyticsEvents.ts`.
- **Browser** (`packages/utils/src/openpanel.ts`): `initOpenPanel`, `trackEvent`, `identifyUser`,
  `setAnalyticsContext`, `clearAnalyticsUser`, `isAnalyticsEnabled`. Upgrade-intent helpers in
  `apps/form-app/src/lib/upgradeAnalytics.ts`.
- Disabled (a no-op) when `OPENPANEL_CLIENT_ID`/`OPENPANEL_CLIENT_SECRET` (backend) or
  `VITE_OPENPANEL_CLIENT_ID` (frontend) is unset. Every server event carries `environment`.

## Rules

1. **The backend is the source of truth for data changes** (a form created, a response submitted, a
   subscription changed). The frontend only tracks browser intent (pages seen, buttons clicked,
   prompts shown). Each event is sent from exactly one place.
2. Event names are `object_action`, snake_case, and must be added to the `ProductEventName` union.
3. Tracking is fire-and-forget: it never throws into, or slows down, the request that caused it.
4. Server events carry `organization_id` and `plan` where cheap. Hot paths (response submission,
   AI usage) do not add a plan lookup per call.

## Identity and PII

- The OpenPanel profile id is the **internal user id**. The frontend identifies a signed-in product
  user (form-app: `useProductAnalyticsIdentity`; admin-app: `useAuth`) with `email`, `firstName`,
  `lastName` and profile properties `organization_id`, `organization_name`, `role`, `plan`
  (admin-app: `platform_role`, `app_user_type: admin`; a separate key so the platform role never
  overwrites the organization `role` when both apps share an OpenPanel project). On sign-out the profile is cleared and the global
  properties removed.
- form-app sets `organization_id` and `plan` as global properties, so every browser event has them.
- **Email and name only ever go on the profile**, through the frontend `identify` call. They are never
  event properties. The backend never identifies; it only attaches `profileId` to events.
- **Respondents are never identified**, and respondent-triggered events (`response_submitted`,
  `response_draft_saved`, respondent `response_edited`) have no `profileId`.
- **Response answers are never sent.** Page URLs are stripped of query strings, fragments and
  invitation ids (`sanitizeAnalyticsUrl`).

## Events

Columns: event, source file, properties (besides `organization_id`/`plan`, which org events carry).

### Acquisition and activation (backend)

| Event | Source | Properties |
| --- | --- | --- |
| `user_signed_up` | `lib/better-auth.ts` (user create hook) | `method` (`email`, `email_otp`, `magic_link`, `google`, `microsoft`, `admin`, `other`), `email_verified` |
| `email_verified` | `lib/better-auth.ts` (`afterEmailVerification`) | — |
| `organization_created` | `lib/better-auth.ts` | `organization_id` |
| `member_invited` | `lib/better-auth.ts` (`afterCreateInvitation`) | `role` |
| `invitation_accepted` | `lib/better-auth.ts` (`afterAcceptInvitation`) | `role` |
| `form_created` | `graphql/resolvers/forms.ts` | `form_id`, `source` (`template`/`quiz`/`blank`/`ai`), `field_count`, `template_id`, `quiz`, `page_mode` (`multipage`/`cards`; `cards` when created as a Card form, from the wizard or a template), `is_first` |
| `template_used` | `graphql/resolvers/forms.ts` | `form_id`, `template_id`, `slug`, `category`, `is_public` |
| `form_published` | `graphql/resolvers/forms.ts` | `form_id`, `has_brand_kit`, `is_first` |
| `first_response_received` | `graphql/resolvers/responses.ts` | `form_id`, `hours_since_form_created` (preview responses ignored) |

### Forms and responses (backend)

| Event | Source | Properties |
| --- | --- | --- |
| `form_unpublished` | `graphql/resolvers/forms.ts` | `form_id` |
| `form_deleted` | `graphql/resolvers/forms.ts` | `form_id`, `was_published` |
| `form_shared` | `services/formSharingService.ts` | `form_id`, `scope`, `default_permission`, `member_count` |
| `response_submitted` | `graphql/resolvers/responses.ts` | `form_id`, `organization_id`, `is_preview` (no plan: hot path) |
| `response_draft_saved` | `graphql/resolvers/responseDrafts.ts` | `form_id` (first save of a draft only) |
| `response_edited` | `graphql/resolvers/responses.ts`, `services/myResponseService.ts` | `form_id`, `editor` (`owner`/`respondent`) |
| `responses_exported` | `graphql/resolvers/unifiedExport.ts` | `form_id`, `format`, `row_count`, `filtered`, `selected_only` |

### Features (backend)

| Event | Source | Properties |
| --- | --- | --- |
| `automation_created` | `graphql/resolvers/automations.ts` | `automation_id`, `form_id`, `trigger_type`, `template`, `node_count`, `action_count`, `action_types` |
| `automation_activated` / `automation_paused` | `graphql/resolvers/automations.ts`, `services/automation/runOutcome.ts` | `automation_id`, `trigger_type`, graph stats, `via`, `reason` (`user`/`auto_failures`) |
| `automation_run_finished` | `services/automation/runOutcome.ts` | `automation_id`, `trigger_type`, `status`, `duration_ms`, `steps`, `is_test` |
| `integration_added` / `integration_removed` | `graphql/resolvers/plugins.ts` | `form_id`, `plugin_type`, `enabled` |
| `integration_backfill_run` | `graphql/resolvers/plugins.ts` | `form_id`, `plugin_type`, `response_count` |
| `automation_backfill_run` | `services/automation/sheetBackfill.ts` | `automation_id`, `form_id`, `action_type`, `response_count` |
| `connection_added` | `services/connectionOAuthFlow.ts` | `provider`, `reconnected`. Never the account email. |
| `connection_shared` / `connection_removed` | `graphql/resolvers/connections.ts` | `provider`, `shared` (shared only) |
| `pdf_template_created` | `graphql/resolvers/pdfTemplates.ts` | `form_id`, `base` (`uploaded_pdf`/`blank`), `page_count` |
| `pdf_generated` | `graphql/resolvers/pdfTemplates.ts`, `services/pdfTemplateService.ts`, `services/pdfGenerationJobService.ts` | `form_id`, `trigger` (`manual`/`email_attachment`/`respondent_copy`/`generator`), `count`, `failed` |
| `quiz_enabled` | `graphql/resolvers/forms.ts` | `form_id`, `grade_release` (only on off → on) |
| `response_tagged` | `graphql/resolvers/tags.ts` | `form_id`, `source: manual` |
| `ai_credits_used` | `services/aiUsageService.ts` | `credits`, `tokens`, `tier` |
| `ai_form_generated` | `graphql/resolvers/ai.ts` | `mode` (`quick`/`standard`/`professional`), `quiz`, `field_count`, `section_count` (pages the multi-page option would make). Only on success; never the prompt, title or labels. |
| `email_sent` | `services/emailService.ts` (observer, wired in `index.ts` to `trackEmailSentEvent`) | `kind` (`form_notification`, `automation`, `respondent_copy`, `invitation`, `otp`, `password_reset`, `magic_link`, `automation_failure`, `form_published`, `other`), `status` (`sent`/`failed`). Never the recipient or content. |

### Limits and revenue (backend)

| Event | Source | Properties |
| --- | --- | --- |
| `limit_reached` | `subscriptions/usageService.ts`, `services/aiUsageService.ts`, `services/automationService.ts` | `limit` (`views`/`submissions`/`emails`/`ai_credits`/`automations`), `percent` (80 or 100), `used`, `cap`. Fires once when usage **crosses** a threshold, not on every request above it. |
| `subscription_started` | `routes/chargebee-webhooks.ts`, `services/chargebeeService.ts` | `plan`, `previous_plan`, `status`, `period`, `currency`, `mrr`, `mrr_delta`, `chargebee_event` |
| `subscription_upgraded` / `subscription_downgraded` | same | as above without `mrr_delta`; rank `free < starter < advanced < enterprise` |
| `subscription_cancelled` | same | as above + `cancel_type` (`scheduled` when cancellation is scheduled, `ended` when it takes effect; both fire, filter by `cancel_type`) |
| `subscription_reactivated` | same | as above |
| `payment_succeeded` | `routes/chargebee-webhooks.ts` | `amount` (major units), `mrr`, `currency`, `period`, `__revenue` (minor units, OpenPanel revenue) |
| `payment_failed` | `routes/chargebee-webhooks.ts` | `amount`, `attempt` |
| `refund_issued` | `routes/chargebee-webhooks.ts` | `amount` (needs `payment_refunded` enabled in the Chargebee webhook settings) |

Billing events are sent only after the webhook was processed successfully and was not a duplicate.
A plan change is reported by whichever sync applies it first: a `subscription_*` webhook,
`payment_succeeded` (it syncs the subscription it carries), or the checkout redirect sync. The redirect
sync reports an already-ended subscription as `subscription_cancelled` (`cancel_type: ended`). The plan
comes from `item_id`, else `item_price_id` without its `-{currency}-{period}` suffix. `refund_initiated`
is not counted (the refund can still fail); only `payment_refunded` is.
`subscription_changed` was removed in favour of the events above.

### Daily snapshot (backend)

`org_daily_snapshot`, one per organization per day at 01:00 UTC, from the pg-boss queue
`product-analytics-snapshot` (`services/productAnalyticsSnapshot.ts`). It is only scheduled when
analytics is configured. Rows come from a fixed set of grouped queries; `buildOrgSnapshots` is pure and
unit-tested.

| Property | Meaning |
| --- | --- |
| `plan`, `subscription_status` | Current subscription |
| `members` | Organization members |
| `total_forms`, `live_forms` | Non-deleted forms; published ones |
| `responses_1d`, `responses_30d` | Responses submitted in the last 1/30 days |
| `views_30d` | Form views in the last 30 days |
| `active_automations`, `automation_runs_1d`, `automation_failures_1d` | Automations with status `ACTIVE`; runs started in the last day, failed ones |
| `active_integrations`, `integrations_<type>` | Enabled plugins, total and per type (`integrations_webhook`, `integrations_google_sheets`, …) |
| `deliveries_failed_1d` | Failed plugin deliveries in the last day |
| `emails_used`, `emails_limit`, `submissions_used`, `submissions_limit` | Usage vs plan limits (`null` limit = unlimited) |
| `ai_credits_used`, `ai_credits_limit` | AI credits in the current usage period; the limit is the effective allowance `aiUsageService` enforces (plan default until Chargebee syncs one, `null` = unlimited) |
| `pdf_generated_1d` | PDFs generated by generators in the last day |
| `days_since_last_activity` | Days since the latest response (any age), form edit, member session or org creation |

### Browser events

| Event | Source | Properties |
| --- | --- | --- |
| `pricing_viewed` | `apps/form-app/src/pages/Pricing.tsx`, `components/subscription/UpgradeModal.tsx` | `source` (`menu`/`limit_banner`/`upgrade_button`/`paywall`/`checkout_cancel`/`direct`, from `?source=`), `surface` (`pricing_page`/`upgrade_modal`). The page waits for `isAnalyticsReady` (session known; for a signed-in user, organization and plan applied). |
| `checkout_started` | `Pricing.tsx`, `UpgradeModal.tsx`, `AddonsCard.tsx`, `BillingSettings.tsx` | `kind` (`plan`/`addon`/`enterprise`), `surface`, `target_plan`, `period`, `currency`, `addon_id` |
| `checkout_completed` | `pages/subscription/success.tsx` | `confirmed` (paid plan seen before the wait timed out), `new_plan` (only when the plan is known to come from this checkout: hosted page synced, or the subscription changed on the page) |
| `checkout_cancelled` | `pages/subscription/cancel.tsx` | — |
| `billing_portal_opened` | `components/settings/BillingSettings.tsx` | — |
| `paywall_shown` | `components/subscription/PaywallImpression.tsx` (in `BillingSettings.tsx`, `AITokenMeter.tsx`) | `gate` (`usage_limit`/`ai_credits`), `surface` |
| `builder_opened` | `pages/CollaborativeFormBuilder.tsx` | — |
| `connection_started` | `hooks/useConnectAccount.ts` | `provider` (`google`/`microsoft`), `surface` (`step`/`settings`). Sent when the user leaves for the provider's sign-in page, a reconnect included. Success is the server's `connection_added`. |
| `connection_failed` | `hooks/useConnectionReturn.ts` | `reason` (a fixed list of codes, see `components/connections/connectionText.ts`; anything else is `unknown`), `surface` |
| `ai_assist_used` | `hooks/useAIChat.ts` | `surface` |
| `ai_proposal_resolved` | `lib/aiProposalAnalytics.ts`, called from `components/form-builder/tool-parts/DestructiveActionCard.tsx`, `ValidationSuggestionCard.tsx`, `AutomationProposalCard.tsx`, `ConditionChangeCard.tsx`, `BrandKitProposalCard.tsx`, `SettingsProposalCard.tsx` and `components/form-builder/conditions/ConditionsTab.tsx` | `proposal_type` (`delete_fields`/`delete_page`/`field_type_change`/`validation`/`condition_rule`/`condition_change` (disable, enable, delete or replace an existing rule)/`automation_create`/`automation_update`/`automation_delete`/`brand_kit`/`settings_change`), `outcome` (`accepted`/`dismissed`), `item_count` (fields in a delete-fields proposal, suggestions in a validation "accept all", otherwise 1). Fires once per proposal when the user clicks accept/confirm or dismiss/cancel/skip on an AI proposal card; never on render. A brand kit, settings or automation proposal counts as accepted only after its mutation succeeds (an automation is created as a draft). No labels, ids or rule/config content. |
| `form_presentation_changed` | `components/form-builder/design/DesignDrawer.tsx`, `components/form-builder/CanvasToolbar.tsx` (Classic / Card switch, `source: toolbar`) | `form_id`, `page_mode` (`multipage` = Classic form, `cards` = Card form), optional `source` (`toolbar`), optional `card_option` (`autoAdvance`/`showQuestionNumbers`/`showQuestionList`/`progressStyle`) and `card_value` (stringified new value; present only when a card option changed). Owner switched between Classic form and Card form, or changed a card option; behind `VITE_ENABLE_CARD_FORMS`. The `presentation` card option was removed when card forms became always full screen. |
| `brand_*` | form-app brand kit and design components | per component |
| `form_viewed`, `form_submitted` | `apps/form-viewer` | `form_id`, `embed_context` |

Page views are recorded automatically (`screen_view`).

## Projects and dashboards

Two OpenPanel projects on analytics.dculus.com: **Dculus Forms** (production) and **Dculus Forms Dev**
(dev frontends and backend). Each environment's frontends and backend share one client: the browser uses
its id only, the backend id + secret (infra `APP_OPENPANEL_CLIENT_ID` / `APP_OPENPANEL_CLIENT_SECRET`).

Dashboards in the production project:

| Dashboard | What it answers |
| --- | --- |
| 1. Growth & Activation | Sign-ups (by method), new organizations, email verification, activation funnel (sign-up → form → publish, 7 days), first responses, invites, templates used, daily active users |
| 2. Forms & Responses | Forms created (by source), form lifecycle, live vs total forms (snapshot), responses (excluding previews), exports, edits, sharing, drafts |
| 3. Features & Usage | Automations and run outcomes, active automations/integrations (snapshot), integrations by type, PDFs, AI credits and assist, emails sent by type and failures, quiz/tags, users per feature |
| 4. Upgrade Intent | Pricing visitors by source and plan, limits reached, paywalls, checkout funnel (24h), checkouts by plan, outcomes, billing portal. Who: Events → `checkout_started` shows each profile's email. |
| 5. Revenue | Revenue and refunds by currency (`amount`, major units), payments succeeded/failed, subscription changes, new MRR, paying orgs by plan (snapshot), cancellations |
| 6. Health & Retention | Active orgs (activity ≤ 7 days, snapshot), orgs by plan, automation and delivery failures, weekly retention after sign-up, 30-day responses |

Snapshot charts sum `org_daily_snapshot` per day, so they start after the first 01:00 UTC run.
Retention reports need each step's event in a `name` filter (`filters[0]`), not only `series[].name`.

## Known gaps

- `user_signed_up` has no template slug: the template a visitor came from is kept in the browser until
  the first form is created; `template_used` records it then.
- `first_response_received.hours_since_form_created` is measured from form creation (forms have no
  published-at timestamp).
- `__revenue` sums mixed currencies (INR and USD); split revenue reports by `currency`.
- `pdf_generated` does not cover single-PDF regeneration from the generator page.
