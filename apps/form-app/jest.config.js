/** @type {import('jest').Config} */
module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'jsdom',
  roots: ['<rootDir>/src'],
  testMatch: [
    '**/__tests__/**/*.{js,jsx,ts,tsx}',
    '**/*.(test|spec).{js,jsx,ts,tsx}'
  ],
  transform: {
    '^.+\\.(js|jsx|ts|tsx)$': 'ts-jest',
  },
  collectCoverageFrom: [
    'src/**/*.{js,jsx,ts,tsx}',
    '!src/**/*.d.ts',
    '!src/main.tsx',
    '!src/vite-env.d.ts'
  ],
  setupFilesAfterEnv: ['<rootDir>/src/setupTests.ts'],
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/src/$1',
    '^@shared/(.*)$': '<rootDir>/../../packages/shared/src/$1',
    // Before the generic @dculus/* rule: `@dculus/types/embed` is a leaf module
    // inside the types package, not a package of its own.
    '^@dculus/types/embed(\\.js)?$': '<rootDir>/../../packages/types/src/embed',
    // `@dculus/types/quiz` is a self-contained leaf (imports only zod + a type)
    // — import it directly to dodge the circular @dculus/types barrel that
    // leaves quiz.ts's runtime consts `undefined` under jest's CJS runner.
    // Brand kit helpers (linkTokensToKit, unlinkTokens, brandImagesOf): leaf module, same reason.
    '^@dculus/types/brandKit(\\.js)?$': '<rootDir>/../../packages/types/src/brandKit',
    '^@dculus/types/quiz(\\.js)?$': '<rootDir>/../../packages/types/src/quiz',
    // Same circular-barrel reason: sanitizeDesignTokens is read off the barrel as undefined under CJS.
    '^@dculus/types/validation(\\.js)?$': '<rootDir>/../../packages/types/src/validation',
    // Error codes are a leaf module inside the types package too.
    '^@dculus/types/graphql(\\.js)?$': '<rootDir>/../../packages/types/src/graphql',
    '^@dculus/(.*)$': '<rootDir>/../../packages/$1/src',
    '^@dculus/type$': '<rootDir>/../../packages/types/src/index',
    '^(\\.{1,2}/.*)\\.js$': '$1',
    '\\.(css|less|scss|sass)$': 'identity-obj-proxy'
  },
  moduleFileExtensions: [
    'js',
    'jsx',
    'ts',
    'tsx',
    'json',
    'node'
  ],
  testPathIgnorePatterns: [
    '<rootDir>/node_modules/',
    '<rootDir>/dist/'
  ],
  transformIgnorePatterns: [
    'node_modules/(?!(.*\\.mjs$|@dculus/|\\.pnpm/nanoid@|nanoid/))'
  ]
};
