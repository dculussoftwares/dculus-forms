#!/usr/bin/env node
/**
 * Self-hosted edition smoke test, run in CI against a real backend started with
 * DCULUS_EDITION=selfhosted on a freshly migrated, empty database.
 *
 * Checks the edition's core promises end to end:
 *   1. the instance reports itself as self-hosted with billing off;
 *   2. the first account creates the organization and gets an unlimited local plan;
 *   3. a second account cannot create another organization;
 *   4. billing operations are refused and catalogs are empty, without Chargebee.
 *
 * Usage: SMOKE_BASE_URL=http://localhost:4100 node scripts/selfhost-smoke.mjs
 */

const BASE_URL = (process.env.SMOKE_BASE_URL ?? 'http://localhost:4100').replace(/\/$/, '');
const run = Date.now().toString(36);
let failures = 0;

function check(condition, message, detail) {
  if (condition) {
    console.log(`  ✓ ${message}`);
  } else {
    failures += 1;
    console.error(`  ✗ ${message}`);
    if (detail !== undefined) console.error(`    ${JSON.stringify(detail)}`);
  }
}

async function graphql(query, token, variables = {}) {
  const response = await fetch(`${BASE_URL}/graphql`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      // Apollo's CSRF prevention wants a non-simple request.
      'apollo-require-preflight': 'true',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ query, variables }),
  });
  return response.json();
}

async function signUp(label) {
  const email = `selfhost-${label}-${run}@example.com`;
  const response = await fetch(`${BASE_URL}/api/auth/sign-up/email`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:3000' },
    body: JSON.stringify({ email, password: `Smoke-${run}-password!`, name: `Smoke ${label}`, callbackURL: '/' }),
  });
  const token = response.headers.get('set-auth-token');
  if (!response.ok || !token) {
    throw new Error(`Sign-up for ${label} failed: ${response.status} ${await response.text()}`);
  }
  return token;
}

async function createOrganization(token, name) {
  const response = await fetch(`${BASE_URL}/api/auth/organization/create`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: 'http://localhost:3000',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ name, slug: `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${run}` }),
  });
  return { status: response.status, body: await response.json().catch(() => null) };
}

const INSTANCE_CONFIG = 'query { instanceConfig { edition billingEnabled canCreateOrganization } }';

async function main() {
  console.log(`Self-hosted smoke test against ${BASE_URL}`);

  const health = await fetch(`${BASE_URL}/health`);
  check(health.ok, 'backend is healthy');

  const before = await graphql(INSTANCE_CONFIG);
  check(before.data?.instanceConfig?.edition === 'selfhosted', 'edition is selfhosted', before);
  check(before.data?.instanceConfig?.billingEnabled === false, 'billing is disabled', before);
  check(before.data?.instanceConfig?.canCreateOrganization === true, 'an empty instance allows the first organization', before);

  // First account: creates the organization.
  const ownerToken = await signUp('owner');
  const created = await createOrganization(ownerToken, 'Smoke Org');
  check(created.status === 200 && created.body?.id, 'the first account creates the organization', created);
  const organizationId = created.body?.id;

  const init = await graphql(
    'mutation($id: ID!) { initializeOrganizationSubscription(organizationId: $id) { success subscription { planId status } } }',
    ownerToken,
    { id: organizationId }
  );
  const plan = init.data?.initializeOrganizationSubscription?.subscription;
  check(init.data?.initializeOrganizationSubscription?.success === true, 'the organization gets a subscription without Chargebee', init);
  check(plan?.planId === 'selfhosted' && plan?.status === 'active', 'the subscription is the unlimited selfhosted plan', plan);

  const after = await graphql(INSTANCE_CONFIG);
  check(after.data?.instanceConfig?.canCreateOrganization === false, 'no further organizations are allowed', after);

  // Second account: cannot create another organization.
  const otherToken = await signUp('second');
  const refused = await createOrganization(otherToken, 'Second Org');
  check(refused.status === 403, 'a second account cannot create an organization', refused);
  const refusedGraphql = await graphql('mutation { createOrganization(name: "Another") { id } }', otherToken);
  check(
    refusedGraphql.errors?.[0]?.extensions?.code === 'FORBIDDEN',
    'the GraphQL createOrganization path refuses too',
    refusedGraphql
  );

  // Billing is off: empty catalogs and refused mutations.
  const plans = await graphql('query { availablePlans { id } }', ownerToken);
  check(Array.isArray(plans.data?.availablePlans) && plans.data.availablePlans.length === 0, 'no plans are offered', plans);
  const checkout = await graphql(
    'mutation { createPortalSession { url } }',
    ownerToken
  );
  check(checkout.errors?.[0]?.extensions?.code === 'BILLING_DISABLED', 'billing mutations are refused', checkout);

  if (failures > 0) {
    console.error(`\n${failures} check(s) failed`);
    process.exit(1);
  }
  console.log('\nAll self-hosted smoke checks passed');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
