/**
 * Test-only stand-in for the parts of Google (OAuth, Sheets, Drive) and Microsoft (OAuth, Graph)
 * that the backend calls. `preload.mjs` sends the backend's requests here; tests drive failures
 * through `/__control/*`. Nothing in the product knows about it.
 *
 * Requests arrive as `/<provider host>/<original path>`. An authorization code of the form
 * `account:<email>` signs that account in.
 */
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';

/** Fixed, so no request can choose how long a timer runs. */
const SLOW_MS = 2000;

const freshState = () => ({
  accounts: new Map(), // email -> { revoked, grant, generation }
  files: new Map(), // id -> { id, owner, name, rows, deleted }
  faults: [], // { match, slow?, status?, times }
  requests: [], // 'METHOD host/path'
  counter: 0,
});

let state = freshState();

const account = (email) => {
  if (!state.accounts.has(email)) state.accounts.set(email, { revoked: false, grant: 1, generation: 1 });
  return state.accounts.get(email);
};

const tokens = (email) => ({
  access_token: `fake-access|${email}|${account(email).generation}|${++state.counter}`,
  refresh_token: `fake-refresh|${email}|${account(email).grant}|${++state.counter}`,
  expires_in: 3600,
});

/** The account a bearer token stands for, or null when the provider would answer 401. */
const caller = (req) => {
  const [kind, email, generation] = String(req.headers.authorization ?? '').replace(/^Bearer /, '').split('|');
  if (kind !== 'fake-access') return null;
  const known = state.accounts.get(email);
  return known && !known.revoked && Number(generation) === known.generation ? email : null;
};

const newFile = (owner, name, rows = []) => {
  const file = { id: `file-${++state.counter}`, owner, name, rows, deleted: false };
  state.files.set(file.id, file);
  return file;
};

const readBody = (req) =>
  new Promise((resolve) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
  });

const json = (text) => {
  try {
    return JSON.parse(text);
  } catch {
    return {};
  }
};

const reply = (res, status, body) => {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(body === undefined ? '' : JSON.stringify(body));
};

const notFound = (res) => reply(res, 404, { error: { code: 404, message: 'Requested entity was not found.' } });

const token = (res, form) => {
  const grant = form.get('grant_type');
  if (grant === 'authorization_code') {
    const email = /^account:(.+)$/.exec(form.get('code') ?? '')?.[1];
    if (!email) return reply(res, 400, { error: 'invalid_grant' });
    account(email).revoked = false; // consenting again restores access, with new tokens only
    return reply(res, 200, tokens(email));
  }
  const [, email, granted] = String(form.get('refresh_token') ?? '').split('|');
  if (!email || account(email).revoked || Number(granted) !== account(email).grant) {
    return reply(res, 400, { error: 'invalid_grant', error_description: 'Token has been expired or revoked.' });
  }
  return reply(res, 200, tokens(email));
};

const fileOf = (owner, id) => {
  const file = state.files.get(id);
  return file && !file.deleted && file.owner === owner ? file : null;
};

const google = (req, res, url, body) => {
  if (url.pathname === '/oauth2.googleapis.com/token') return token(res, new URLSearchParams(body));
  const owner = caller(req);
  if (!owner) return reply(res, 401, { error: { code: 401, message: 'Invalid Credentials' } });
  const path = decodeURIComponent(url.pathname);

  if (path === '/www.googleapis.com/oauth2/v2/userinfo') return reply(res, 200, { email: owner });

  if (path === '/sheets.googleapis.com/v4/spreadsheets' && req.method === 'POST') {
    return reply(res, 200, { spreadsheetId: newFile(owner, json(body).properties?.title).id });
  }

  const values = /^\/sheets\.googleapis\.com\/v4\/spreadsheets\/([^/]+)\/values\/(.+)$/.exec(path);
  if (values) {
    const file = fileOf(owner, values[1]);
    if (!file) return notFound(res);
    if (req.method === 'PUT') {
      file.rows[0] = json(body).values[0];
      return reply(res, 200, {});
    }
    if (req.method === 'POST' && values[2].endsWith(':append')) {
      const start = file.rows.length + 1;
      file.rows.push(...json(body).values);
      return reply(res, 200, { updates: { updatedRange: `Sheet1!A${start}:Z${file.rows.length}` } });
    }
    return reply(res, 200, { values: file.rows.slice(0, 1) });
  }

  const drive = /^\/www\.googleapis\.com\/drive\/v3\/files\/([^/]+)$/.exec(path);
  if (drive) {
    const file = fileOf(owner, drive[1]);
    if (!file) return notFound(res);
    if (req.method === 'DELETE') file.deleted = true;
    if (req.method === 'PATCH') file.name = json(body).name ?? file.name;
    return reply(res, 200, { id: file.id, parents: [] });
  }
  return notFound(res);
};

const columnIndex = (letters) => [...letters].reduce((index, c) => index * 26 + c.charCodeAt(0) - 64, 0) - 1;

const microsoft = (req, res, url, body) => {
  if (url.pathname === '/login.microsoftonline.com/common/oauth2/v2.0/token') {
    return token(res, new URLSearchParams(body));
  }
  const owner = caller(req);
  if (!owner) return reply(res, 401, { error: { code: 'InvalidAuthenticationToken', message: 'Access token is invalid.' } });
  const path = decodeURIComponent(url.pathname).replace('/graph.microsoft.com/v1.0', '');

  if (path === '/me') return reply(res, 200, { mail: owner, displayName: owner });

  const create = /^\/me\/drive\/(?:root:|items\/[^/]+:)\/(.+)\.xlsx:\/content$/.exec(path);
  if (create && req.method === 'PUT') {
    const file = newFile(owner, create[1]);
    return reply(res, 201, { id: file.id, webUrl: `https://onedrive.example.test/${file.id}`, parentReference: {} });
  }

  const item = /^\/me\/drive\/items\/([^/]+)(\/workbook\/.*)?$/.exec(path);
  if (!item) return notFound(res);
  const file = fileOf(owner, item[1]);
  if (!file) return notFound(res);
  const rest = item[2];
  if (!rest) {
    if (req.method === 'PATCH') file.name = String(json(body).name ?? file.name).replace(/\.xlsx$/, '');
    return reply(res, 200, { id: file.id, webUrl: `https://onedrive.example.test/${file.id}` });
  }
  if (rest.endsWith('/usedRange')) return reply(res, 200, { rowCount: Math.max(file.rows.length, 1) });
  const range = /range\(address='([A-Z]+)(\d+):([A-Z]+)(\d+)'\)$/.exec(rest);
  if (!range) return notFound(res);
  if (req.method === 'PATCH') {
    const first = Number(range[2]) - 1;
    json(body).values.forEach((row, offset) => {
      file.rows[first + offset] = row.slice(0, columnIndex(range[3]) + 1);
    });
    return reply(res, 200, {});
  }
  return reply(res, 200, { values: file.rows.slice(0, 1) });
};

const control = (req, res, url, body) => {
  const input = json(body);
  switch (url.pathname.replace('/__control/', '')) {
    case 'reset':
      state = freshState();
      break;
    case 'revoke': // refresh fails with invalid_grant and every token is refused
      account(input.account).revoked = true;
      account(input.account).grant += 1;
      account(input.account).generation += 1;
      break;
    case 'expire-access': // live access tokens get 401, refreshing still works
      account(input.account).generation += 1;
      break;
    case 'delete-file':
      if (state.files.has(input.id)) state.files.get(input.id).deleted = true;
      break;
    case 'add-folder': // a Drive / OneDrive folder the account may create files in
      return reply(res, 200, { id: newFile(input.account, 'folder').id });
    case 'fault': // slow (`slow`) or broken (`status`) replies for requests containing `match`
      state.faults.push({ times: Infinity, ...input });
      break;
    case 'clear-faults':
      state.faults = [];
      break;
    case 'state':
      return reply(res, 200, { files: [...state.files.values()], requests: state.requests });
    default:
      return notFound(res);
  }
  return reply(res, 200, {});
};

export const handler = async (req, res) => {
  const url = new URL(req.url, 'http://fake.invalid');
  const body = await readBody(req);
  if (url.pathname.startsWith('/__control/')) return control(req, res, url, body);

  const request = `${req.method} ${decodeURIComponent(url.pathname.slice(1) + url.search)}`;
  state.requests.push(request);
  const fault = state.faults.find((entry) => entry.times > 0 && request.includes(entry.match));
  if (fault) {
    fault.times -= 1;
    if (fault.slow) await new Promise((resolve) => setTimeout(resolve, SLOW_MS));
    if (fault.status) return reply(res, fault.status, { error: { message: 'Injected test failure' } });
  }
  const isMicrosoft = /^\/(login\.microsoftonline|graph\.microsoft)\.com\//.test(url.pathname);
  return (isMicrosoft ? microsoft : google)(req, res, url, body);
};

export const startFakeProviders = (port) =>
  new Promise((resolve, reject) => {
    const server = createServer((req, res) => {
      handler(req, res).catch((error) => reply(res, 500, { error: { message: error.message } }));
    });
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve(server));
  });

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.FAKE_PROVIDERS_PORT ?? 4790);
  await startFakeProviders(port);
  console.log(`Fake providers listening on http://127.0.0.1:${port}`);
}
