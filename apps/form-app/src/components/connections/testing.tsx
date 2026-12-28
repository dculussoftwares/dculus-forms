/** Test helpers for the account and spreadsheet UI: a scripted Apollo and plain versions of the UI kit. */
import React from 'react';
import type { Connection } from '../../graphql/connections';

/** Operations are plain text here: the tests replace `gql` with a function returning its text. */
type Document = string;
type Variables = Record<string, unknown>;
type Handler = (variables: never) => unknown;

interface Answer {
  data?: unknown;
  error?: Error;
}
interface QueryOptions {
  skip?: boolean;
  variables?: Variables;
}
interface FakeCache {
  writeQuery: (options: { query: Document; data: unknown }) => void;
}
type Update = (cache: FakeCache, result: Answer) => void;

/** Answers by operation name. A handler returning an Error makes that operation fail. */
export const server: { handlers: Record<string, Handler>; calls: { name: string; variables: Variables }[]; polling: number } = {
  handlers: {},
  calls: [],
  polling: 0,
};
/** Operations whose handler has not answered yet. */
export const pendingQueries = new Set<string>();
let version = 0;
/** What a mutation wrote into the cache; replaced by the next answer from the server. */
const cached = new Map<string, unknown>();
const listeners = new Set<() => void>();

const notify = () => {
  version += 1;
  listeners.forEach((listener) => listener());
};

/** Re-reads every query from the server, as a poll or a refetch would. */
export const refresh = () => {
  cached.clear();
  notify();
};

const operationName = (document: Document) => /(?:query|mutation)\s+(\w+)/.exec(document)![1];

const answer = (document: Document, variables: Variables = {}): Answer => {
  const name = operationName(document);
  const result = server.handlers[name]?.(variables as never);
  return result instanceof Error ? { error: result, data: undefined } : { data: result, error: undefined };
};

const cache: FakeCache = {
  writeQuery: ({ query, data }) => void cached.set(operationName(query), data),
};

/** As if an earlier visit had left this answer in the cache. */
export const seedCache = (name: string, data: unknown) => cached.set(name, data);

const execute = async (document: Document, variables: Variables = {}, update?: Update) => {
  server.calls.push({ name: operationName(document), variables });
  const result = answer(document, variables);
  if (!result.error) update?.(cache, result);
  notify();
  return result;
};

export const callsTo = (name: string) => server.calls.filter((call) => call.name === name).map((call) => call.variables);

export const resetServer = () => {
  server.handlers = {};
  server.calls = [];
  server.polling = 0;
  pendingQueries.clear();
  cached.clear();
};

const startPolling = () => {
  server.polling += 1;
};
const stopPolling = () => {
  server.polling -= 1;
};
const refetch = async () => refresh();

export const apolloReact = {
  useApolloClient: () => ({ query: ({ query, variables }: { query: Document; variables: Variables }) => execute(query, variables) }),
  useQuery: (document: Document, options: QueryOptions = {}) => {
    React.useSyncExternalStore(
      (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      () => version
    );
    const name = operationName(document);
    const loading = !options.skip && pendingQueries.has(name);
    const written = cached.get(name);
    const result =
      options.skip || loading || written
        ? { data: options.skip ? undefined : written, error: undefined }
        : answer(document, options.variables);
    return { ...result, loading, refetch, startPolling, stopPolling };
  },
  useLazyQuery: (document: Document) => {
    const [result, setResult] = React.useState<object>({});
    return [async ({ variables }: { variables: Variables }) => setResult(await execute(document, variables)), result];
  },
  useMutation: (document: Document, options: { update?: Update } = {}) => [
    ({ variables }: { variables: Variables }) => execute(document, variables, options.update),
    { loading: false },
  ],
};

const el =
  (tag: string) =>
  ({ children, variant: _variant, size: _size, asChild, ...props }: any) =>
    asChild ? React.cloneElement(children, props) : React.createElement(tag, props, children);
const Pass = ({ children }: any) => <>{children}</>;

export const toasts = { error: jest.fn(), success: jest.fn() };

export const uiKit: any = new Proxy(
  {
    Button: el('button'),
    Badge: el('span'),
    Card: el('div'),
    Label: el('label'),
    Input: (props: any) => <input {...props} />,
    LoadingSpinner: () => <span>loading</span>,
    Progress: ({ value, 'aria-label': label }: any) => <div role="progressbar" aria-valuenow={value} aria-label={label} />,
    Switch: ({ checked, onCheckedChange, ...props }: any) => (
      <button type="button" role="switch" aria-checked={checked} onClick={() => onCheckedChange(!checked)} {...props} />
    ),
    AlertDialog: ({ open, children }: any) => (open ? <div role="alertdialog">{children}</div> : null),
    AlertDialogAction: el('button'),
    AlertDialogCancel: el('button'),
    DropdownMenuContent: ({ children }: any) => <div role="menu">{children}</div>,
    DropdownMenuItem: el('button'),
    toastError: (...args: unknown[]) => toasts.error(...args),
    toastSuccess: (...args: unknown[]) => toasts.success(...args),
  } as Record<string, unknown>,
  { get: (target, key: string) => (key === '__esModule' ? undefined : (target[key] ?? Pass)) }
);

const translate = (key: string, options?: { values?: Record<string, unknown> }) =>
  options?.values ? `${key}(${Object.values(options.values).join(',')})` : key;
export const translation = { useTranslation: () => ({ t: translate, locale: 'en' }) };

export const connection = (overrides: Partial<Connection> = {}): Connection => ({
  id: 'mine',
  provider: 'google',
  accountEmail: 'me@example.com',
  shared: false,
  status: 'ACTIVE',
  connectedBy: { id: 'u1', name: 'Me' },
  isMine: true,
  canManage: true,
  canShare: true,
  needsReplacing: false,
  ...overrides,
});

/** A colleague's account, as a plain member sees it. */
export const colleaguesConnection = (overrides: Partial<Connection> = {}): Connection =>
  connection({
    id: 'theirs',
    accountEmail: '',
    connectedBy: { id: 'u2', name: 'Ravi' },
    isMine: false,
    canManage: false,
    canShare: false,
    ...overrides,
  });
