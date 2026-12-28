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
let version = 0;
const listeners = new Set<() => void>();

/** Re-reads every query, as a poll or a refetch would. */
export const refresh = () => {
  version += 1;
  listeners.forEach((listener) => listener());
};

const operationName = (document: string) => /(?:query|mutation)\s+(\w+)/.exec(document)![1];

const answer = (document: string, variables: any) => {
  const name = operationName(document);
  const result = server.handlers[name]?.(variables);
  return result instanceof Error ? { error: result, data: undefined } : { data: result, error: undefined };
};

const execute = async (document: string, variables: any) => {
  server.calls.push({ name: operationName(document), variables });
  const result = answer(document, variables);
  refresh();
  return result;
};

export const callsTo = (name: string) => server.calls.filter((call) => call.name === name).map((call) => call.variables);

export const resetServer = () => {
  server.handlers = {};
  server.calls = [];
  server.polling = 0;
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
    const result = options.skip ? { data: undefined, error: undefined } : answer(document, options.variables);
    return { ...result, loading: false, refetch, startPolling, stopPolling };
  },
  useLazyQuery: (document: any) => {
    const [result, setResult] = React.useState<object>({});
    return [async ({ variables }: any) => setResult(await execute(document, variables)), result];
  },
  useMutation: (document: any) => [({ variables }: any) => execute(document, variables), { loading: false }],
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
