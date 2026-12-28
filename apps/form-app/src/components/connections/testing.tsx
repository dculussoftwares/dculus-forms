/** Test helpers for the account and spreadsheet UI: a scripted Apollo and plain versions of the UI kit. */
import React from 'react';
import type { Connection } from '../../graphql/connections';

type Handler = (variables: any) => unknown;

/** Answers by operation name. A handler returning an Error makes that operation fail. */
export const server: { handlers: Record<string, Handler>; calls: { name: string; variables: any }[]; polling: number } = {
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

const operationName = (document: string) => /(?:query|mutation)\s+(\w+)/.exec(document)![1];

const answer = (document: string, variables: any) => {
  const name = operationName(document);
  const result = server.handlers[name]?.(variables);
  return result instanceof Error ? { error: result, data: undefined } : { data: result, error: undefined };
};

const cache = {
  writeQuery: ({ query, data }: any) => cached.set(operationName(query), data),
};

const execute = async (document: string, variables: any, update?: (c: typeof cache, result: any) => void) => {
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
  useApolloClient: () => ({ query: ({ query, variables }: any) => execute(query, variables) }),
  useQuery: (document: any, options: any = {}) => {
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
      options.skip || loading
        ? { data: undefined, error: undefined }
        : written
          ? { data: written, error: undefined }
          : answer(document, options.variables);
    return { ...result, loading, refetch, startPolling, stopPolling };
  },
  useLazyQuery: (document: any) => {
    const [result, setResult] = React.useState<object>({});
    return [async ({ variables }: any) => setResult(await execute(document, variables)), result];
  },
  useMutation: (document: any, options: any = {}) => [
    ({ variables }: any) => execute(document, variables, options.update),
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
