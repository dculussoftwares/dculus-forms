// End-to-end check of the self-hosted Docker stack, through Caddy's public ports only.
// Run from deploy/selfhost after test/make-env.sh and 'docker compose up -d --build'.
import { execFileSync } from 'node:child_process';

const STACK_DIR = process.env.STACK_DIR ?? process.cwd();

const APP = 'http://localhost:3000';
const VIEWER = 'http://localhost:3001';
const API = 'http://localhost:4000';
const STORAGE = 'http://localhost:9000';
const MAILPIT = 'http://localhost:8025';
const run = Date.now().toString(36);
let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
  if (!ok) failures++;
};
const sh = (cmd, args, input) => execFileSync(cmd, args, { input, cwd: STACK_DIR, stdio: ['pipe', 'pipe', 'ignore'] }).toString().trim();
const psql = (sql) => sh('docker', ['compose', 'exec', '-T', 'postgres', 'psql', '-U', 'dculus', '-d', 'dculus_forms', '-tAc', sql]);
const aws = (args, input) => sh('docker', ['compose', 'run', '--rm', '-T', '--entrypoint', 'aws', 'storage-init', '--endpoint-url', 'http://storage:9000', ...args], input);

for (let i = 0; i < 60; i++) {
  try { if ((await fetch(`${API}/health`)).ok) break; } catch {}
  await new Promise((r) => setTimeout(r, 2000));
}

// 1. Web apps + generated config
const appHtml = await fetch(APP);
check('form-app served on :3000', appHtml.ok && (await appHtml.text()).includes('config.js'));
check('form-app security headers', appHtml.headers.get('x-content-type-options') === 'nosniff', `csp=${!!appHtml.headers.get('content-security-policy')}`);
const redirectHtml = await (await fetch(`${APP}/redirect`)).text();
check('form-app /redirect serves the Microsoft sign-in page', redirectHtml.includes('<title>Signing in</title>'));
const appCfg = await (await fetch(`${APP}/config.js`)).text();
check('form-app config.js is selfhosted', appCfg.includes('"VITE_DCULUS_EDITION": "selfhosted"') && appCfg.includes(`"VITE_API_URL": "${API}"`));
const deepLink = await fetch(`${APP}/dashboard`);
check('form-app SPA fallback for deep links', deepLink.ok && (await deepLink.text()).includes('<div id="root"'));
const viewerCfg = await (await fetch(`${VIEWER}/config.js`)).text();
check('form-viewer served on :3001 with config', viewerCfg.includes('selfhosted'));

// 2. API through Caddy
const gql = async (query, token, variables) => {
  const r = await fetch(`${API}/graphql`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'apollo-require-preflight': 'true', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ query, variables }),
  });
  return r.json();
};
const cfg0 = await gql('{ instanceConfig { edition billingEnabled canCreateOrganization } }');
check('instanceConfig before first sign-up', cfg0.data?.instanceConfig?.edition === 'selfhosted' && cfg0.data.instanceConfig.billingEnabled === false && cfg0.data.instanceConfig.canCreateOrganization === true, JSON.stringify(cfg0.data ?? cfg0.errors));
check('single-organization index created at startup', psql(`SELECT count(*) FROM pg_indexes WHERE indexname='organization_selfhosted_single_instance'`) === '1');

// 3. Real email-code sign-in (creates the account), code read from Mailpit
const authHeaders = { 'Content-Type': 'application/json', Origin: APP };
async function signInWithEmailCode(email) {
  const send = await fetch(`${API}/api/auth/email-otp/send-verification-otp`, { method: 'POST', headers: authHeaders, body: JSON.stringify({ email, type: 'sign-in' }) });
  if (!send.ok) return { error: `send ${send.status} ${await send.text()}` };
  let otp;
  for (let i = 0; i < 20 && !otp; i++) {
    await new Promise((r) => setTimeout(r, 1000));
    const list = await (await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`)).json();
    const id = list.messages?.[0]?.ID;
    if (id) {
      const msg = await (await fetch(`${MAILPIT}/api/v1/message/${id}`)).json();
      otp = /\b(\d{6})\b/.exec(msg.Text ?? msg.HTML ?? '')?.[1];
    }
  }
  if (!otp) return { error: 'no code in Mailpit' };
  const r = await fetch(`${API}/api/auth/sign-in/email-otp`, { method: 'POST', headers: authHeaders, body: JSON.stringify({ email, otp }) });
  return { status: r.status, token: r.headers.get('set-auth-token'), body: await r.text() };
}
const owner = await signInWithEmailCode(`owner-${run}@example.com`);
check('owner signs up with an emailed code (SMTP works)', !!owner.token, owner.error ?? `status ${owner.status}`);

const created = await fetch(`${API}/api/auth/organization/create`, {
  method: 'POST', headers: { ...authHeaders, Authorization: `Bearer ${owner.token}` },
  body: JSON.stringify({ name: 'Acme', slug: `acme-${run}` }),
});
const org = await created.json();
check('owner creates the organization', created.ok && !!org.id, `status ${created.status}`);
// The app provisions the subscription row via GraphQL after creating the organization.
const init = await gql(`mutation { initializeOrganizationSubscription(organizationId: "${org.id}") { success } }`, owner.token);
const plan = psql(`SELECT "planId" FROM subscription WHERE "organizationId"='${org.id}'`);
check('organization gets the unlimited selfhosted plan', plan === 'selfhosted', `plan=${plan || 'none'} ${JSON.stringify(init.errors?.[0]?.message ?? '')}`);

const cfg1 = await gql('{ instanceConfig { canCreateOrganization } }');
check('instanceConfig after: no more organizations', cfg1.data?.instanceConfig?.canCreateOrganization === false);

const second = await signInWithEmailCode(`second-${run}@other.org`);
check('second person can still sign up', !!second.token, second.error ?? `status ${second.status}`);
const refused = await fetch(`${API}/api/auth/organization/create`, {
  method: 'POST', headers: { ...authHeaders, Authorization: `Bearer ${second.token}` },
  body: JSON.stringify({ name: 'Other', slug: `other-${run}` }),
});
const refusedBody = await refused.json().catch(() => ({}));
check('second organization refused (403, not allowed)', refused.status === 403 && refusedBody.code === 'YOU_ARE_NOT_ALLOWED_TO_CREATE_A_NEW_ORGANIZATION', `status ${refused.status} ${refusedBody.code}`);
const plans = await gql('{ availablePlans { id } }', owner.token);
check('no billing catalog', Array.isArray(plans.data?.availablePlans) && plans.data.availablePlans.length === 0);

// 4. Files through Caddy :9000
aws(['s3', 'cp', '-', `s3://dculus-public/check-${run}.txt`], 'public-ok');
aws(['s3', 'cp', '-', `s3://dculus-private/check-${run}.txt`], 'private-ok');
const pub = await fetch(`${STORAGE}/dculus-public/check-${run}.txt`);
check('public file readable via Caddy', pub.ok && (await pub.text()) === 'public-ok');
const privAnon = await fetch(`${STORAGE}/dculus-private/check-${run}.txt`);
check('private file refused without signature', privAnon.status === 403, `status ${privAnon.status}`);
// The backend signs for storage:9000 and rewrites the origin to STORAGE_URL; do the same.
const signed = aws(['s3', 'presign', `s3://dculus-private/check-${run}.txt`, '--expires-in', '300']);
const browserUrl = new URL(signed);
browserUrl.protocol = 'http:'; browserUrl.hostname = 'localhost'; browserUrl.port = '9000';
const privSigned = await fetch(browserUrl);
check('private file readable with a signed link via Caddy', privSigned.ok && (await privSigned.text()) === 'private-ok', `status ${privSigned.status}`);
// The web apps fetch() files (e.g. PDF previews), so storage must answer CORS for the app origin only.
const corsApp = await fetch(browserUrl, { headers: { Origin: APP } });
check('storage allows the app origin (CORS)', corsApp.headers.get('access-control-allow-origin') === APP, `got ${corsApp.headers.get('access-control-allow-origin')}`);
const corsOther = await fetch(browserUrl, { headers: { Origin: 'https://other.example' } });
check('storage does not allow other origins', !corsOther.headers.get('access-control-allow-origin'));

// 5. What people use it for: template -> form -> upload -> response -> export
const templates = (await gql('{ templates { id slug } }', owner.token)).data?.templates ?? [];
check('built-in templates are available', templates.length > 10, `${templates.length} templates`);
const formSchema = {
  layout: { theme: 'light', textColor: '#000000', spacing: 'normal', code: 'L1', content: '', customBackGroundColor: '#ffffff', backgroundImageKey: '', pageMode: 'multipage' },
  isShuffleEnabled: false,
  pages: [{ id: 'p1', title: 'Page 1', order: 0, fields: [
    { id: 'name', type: 'text_input_field', label: 'Name', validation: { required: true, type: 'text_field_validation' } },
    { id: 'cv', type: 'file_upload_field', label: 'CV', maxFiles: 1, validation: { required: false } },
  ] }],
};
const CREATE = 'mutation($input: CreateFormInput!) { createForm(input: $input) { id } }';
const fromTemplate = await gql(CREATE, owner.token, { input: { title: 'From template', organizationId: org.id, templateId: templates[0]?.id } });
check('form created from a template', !!fromTemplate.data?.createForm?.id, JSON.stringify(fromTemplate.errors?.[0]?.message ?? ''));
const formId = (await gql(CREATE, owner.token, { input: { title: 'Job application', organizationId: org.id, formSchema } })).data?.createForm?.id;
const published = await gql('mutation($id: ID!) { updateForm(id: $id, input: { isPublished: true }) { isPublished } }', owner.token, { id: formId });
check('form created and published', published.data?.updateForm?.isPublished === true, JSON.stringify(published.errors?.[0]?.message ?? ''));
const upload = new FormData();
upload.append('type', 'FormResponse');
upload.append('formId', formId);
upload.append('file', new Blob(['my cv'], { type: 'text/plain' }), 'cv.txt');
const uploaded = await fetch(`${API}/upload`, { method: 'POST', body: upload });
const file = await uploaded.json();
check('respondent uploads a file without an account', uploaded.ok && !!file.key, `status ${uploaded.status}`);
const submitted = await gql('mutation($input: SubmitResponseInput!) { submitResponse(input: $input) { id } }', undefined, { input: { formId, data: { name: 'Asha', cv: [file.key] } } });
check('respondent submits the form', !!submitted.data?.submitResponse?.id, JSON.stringify(submitted.errors?.[0]?.message ?? ''));
const exported = await gql('mutation($id: ID!) { generateFormResponseReport(formId: $id, format: CSV) { downloadUrl } }', owner.token, { id: formId });
const csv = await fetch(exported.data?.generateFormResponseReport?.downloadUrl ?? 'http://localhost:1').catch(() => null);
check('owner downloads the CSV export', !!csv?.ok && (await csv.text()).includes('Asha'), `status ${csv?.status}`);

// 6. Features without keys are off, say so, and are hidden in the apps
const ai = await gql('mutation($org: ID!) { generateFormWithAI(prompt: "contact form", organizationId: $org) { suggestedTitle } }', owner.token, { org: org.id });
check('AI without keys gives a clear error', ai.errors?.[0]?.extensions?.code === 'AI_NOT_CONFIGURED', ai.errors?.[0]?.message);
check('the app hides features without keys', ['AI', 'GOOGLE_SIGN_IN', 'PEXELS', 'BOT_PROTECTION'].every((f) => appCfg.includes(`"VITE_FEATURE_${f}": "false"`)));

console.log(failures ? `\n${failures} check(s) failed` : '\nALL CHECKS PASSED');
process.exit(failures ? 1 : 0);
