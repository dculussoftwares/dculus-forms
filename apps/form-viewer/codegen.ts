import type { CodegenConfig } from '@graphql-codegen/cli';

/**
 * Types for form-viewer's GraphQL operations, generated from the backend's
 * code-first schema. `pnpm codegen` rewrites src/graphql/types.generated.ts;
 * `type-check` fails while it is out of date, so a backend rename or a
 * nullability change surfaces at build time instead of at runtime.
 */
const config: CodegenConfig = {
  schema: '../backend/src/graphql/schema.ts',
  documents: ['src/**/*.{ts,tsx}', '!src/**/*.test.{ts,tsx}', '!src/graphql/types.generated.ts'],
  generates: {
    'src/graphql/types.generated.ts': {
      plugins: ['typescript-operations'],
      config: {
        scalars: { JSON: 'Record<string, unknown>' },
        enumType: 'string-literal',
        avoidOptionals: { field: true, inputValue: false, object: true },
        skipTypename: true,
        useTypeImports: true,
      },
    },
  },
};

export default config;
