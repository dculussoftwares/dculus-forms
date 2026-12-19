import { describe, it, expect, vi } from 'vitest';
import { ApolloServer } from '@apollo/server';
import { makeExecutableSchema } from '@graphql-tools/schema';

vi.mock('../logger.js', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

const { formatGraphQLClientError } = await import('../graphqlClientErrors.js');

const schema = makeExecutableSchema({
  typeDefs: `type Query { formTitle: String }`,
  resolvers: { Query: { formTitle: () => 'x' } },
});

const run = async (query: string) => {
  const server = new ApolloServer({
    schema,
    introspection: false,
    hideSchemaDetailsFromClientErrors: true,
    formatError: formatGraphQLClientError,
  });
  await server.start();
  const res = await server.executeOperation({ query });
  await server.stop();
  if (res.body.kind !== 'single') throw new Error('unexpected response kind');
  return res.body.singleResult.errors ?? [];
};

describe('GraphQL validation errors', () => {
  it('does not suggest schema names for an unknown field', async () => {
    const errors = await run('{ formTitel }');
    expect(errors).toHaveLength(1);
    expect(errors[0].message).not.toMatch(/Did you mean/i);
    expect(JSON.stringify(errors)).not.toContain('formTitle');
  });

  it('reports validation failures with GRAPHQL_VALIDATION_FAILED, not INTERNAL_SERVER_ERROR', async () => {
    const errors = await run('{ formTitel }');
    expect(errors[0].extensions?.code).toBe('GRAPHQL_VALIDATION_FAILED');
  });

  it('reports syntax errors with GRAPHQL_PARSE_FAILED', async () => {
    const errors = await run('{ formTitle ');
    expect(errors[0].extensions?.code).toBe('GRAPHQL_PARSE_FAILED');
  });
});
