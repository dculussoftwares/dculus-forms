import { ApolloClient, ApolloLink, InMemoryCache, createHttpLink } from '@apollo/client';
import { GraphQLWsLink } from '@apollo/client/link/subscriptions';
import { getMainDefinition } from '@apollo/client/utilities';
import { createClient } from 'graphql-ws';
import { SetContextLink } from '@apollo/client/link/context';
import { getGraphQLUrl, getGraphQLWsUrl } from '../lib/config';
import { getRespondentToken } from '../lib/respondentAuth';

const graphqlUrl = getGraphQLUrl();

const httpLink = createHttpLink({
  uri: graphqlUrl,
  credentials: 'include', // send cookies for authenticated endpoints (e.g. analytics)
});

// Attaches a respondent's bearer token (set after Google/OTP sign-in) so
// gated forms resolve to OPEN/DOMAIN_REJECTED instead of SIGN_IN_REQUIRED.
// No-op for anonymous forms since no token is ever set for them.
const authLink = new SetContextLink((prevContext) => {
  const token = getRespondentToken();
  const headers = (prevContext as Record<string, unknown>).headers as Record<string, string> | undefined;

  if (token) {
    return { headers: { ...headers, authorization: `Bearer ${token}` } };
  }
  return { headers: { ...headers } };
});

// Subscriptions (public live results only) use graphql-ws. The socket is lazy:
// it never opens unless a subscription runs, so every other page behaves as
// before. Anonymous: no connection params are sent.
const wsLink = new GraphQLWsLink(
  createClient({
    url: getGraphQLWsUrl(),
    lazy: true,
    retryAttempts: 3,
  })
);

const link = ApolloLink.split(
  ({ query }) => {
    const definition = getMainDefinition(query);
    return definition.kind === 'OperationDefinition' && definition.operation === 'subscription';
  },
  wsLink,
  authLink.concat(httpLink)
);

export const client = new ApolloClient({
  link,
  cache: new InMemoryCache(),
  defaultOptions: {
    watchQuery: {
      errorPolicy: 'all',
    },
    query: {
      errorPolicy: 'all',
    },
    mutate: {
      errorPolicy: 'all',
    },
  },
});