import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { pdfmeWorkerAssetFallbackPlugin } from './vite-pdfme-worker-fallback';

// MSAL popup sign-in returns to /redirect; Cloudflare Pages serves redirect.html there, Vite needs a rewrite.
const msalRedirectPagePlugin = (): Plugin => ({
  name: 'msal-redirect-page',
  configureServer(server) {
    server.middlewares.use((req, _res, next) => {
      if (req.url && /^\/redirect(\?|#|$)/.test(req.url)) req.url = req.url.replace('/redirect', '/redirect.html');
      next();
    });
  },
});

export default defineConfig({
  plugins: [react(), pdfmeWorkerAssetFallbackPlugin(), msalRedirectPagePlugin()],
  resolve: {
    alias: [
      { find: '@', replacement: path.resolve(__dirname, './src') },
      { find: '@dculus/ui', replacement: path.resolve(__dirname, '../../packages/ui/src') },
      { find: '@dculus/utils', replacement: path.resolve(__dirname, '../../packages/utils/src') },
      {
        find: '@dculus/types/graphql',
        replacement: path.resolve(__dirname, '../../packages/types/src/graphql.ts'),
      },
      {
        find: '@dculus/types/quiz.js',
        replacement: path.resolve(__dirname, '../../packages/types/src/quiz.ts'),
      },
      {
        find: '@dculus/types/quiz',
        replacement: path.resolve(__dirname, '../../packages/types/src/quiz.ts'),
      },
      {
        find: '@dculus/types/brandKit.js',
        replacement: path.resolve(__dirname, '../../packages/types/src/brandKit.ts'),
      },
      {
        find: '@dculus/types/embed.js',
        replacement: path.resolve(__dirname, '../../packages/types/src/embed.ts'),
      },
      {
        find: '@dculus/types/embed',
        replacement: path.resolve(__dirname, '../../packages/types/src/embed.ts'),
      },
      {
        find: '@dculus/types',
        replacement: path.resolve(__dirname, '../../packages/types/src/index.ts'),
      },
      {
        find: '@dculus/plugins',
        replacement: path.resolve(__dirname, '../../packages/plugins/src/index.ts'),
      },
    ],
  },
  build: {
    // The pdfme designer (@pdfme/ui, @pdfme/schemas) is lazy-loaded via
    // React.lazy() in App.tsx and never lands in the initial page load, so
    // its large chunk size doesn't affect load performance — raise the limit
    // to stop Rollup warning about it.
    chunkSizeWarningLimit: 1000,
    rollupOptions: {
      input: {
        main: path.resolve(__dirname, 'index.html'),
        redirect: path.resolve(__dirname, 'redirect.html'),
      },
      output: {
        // P2-20: Split heavy third-party libraries into named chunks to improve
        // caching and reduce initial bundle size.
        manualChunks(id) {
          // Vite's dynamic-import helper is imported by main; if it lands in a
          // vendor chunk that chunk becomes eager (it was vendor-pdfme, 7 MB).
          if (id.includes('vite/preload-helper') || id.includes('commonjsHelpers')) return 'vite-helpers';
          if (!id.includes('node_modules')) return;
          // Match on the real package name (last node_modules segment). Substring
          // matching on the full path is wrong under pnpm: a path such as
          // `.pnpm/@pdfme+ui@6_date-fns@4/node_modules/date-fns/...` contains
          // "@pdfme", which used to drag date-fns, lucide and others into the
          // 7 MB pdfme chunk that the main entry then had to load eagerly.
          const tail = id.split('node_modules/').pop()!;
          const pkg = tail.split('/').slice(0, tail.startsWith('@') ? 2 : 1).join('/');
          const scope = pkg.split('/')[0];
          if (pkg === 'yjs') return 'vendor-yjs';
          if (pkg === 'recharts') return 'vendor-recharts';
          if (scope === '@apollo' || pkg === 'graphql') return 'vendor-apollo';
          if (scope === '@sentry' || scope === '@sentry-internal') return 'vendor-sentry';
          if (pkg === 'better-auth' || scope === '@better-auth' || scope === '@better-fetch') return 'vendor-auth';
          if (scope === '@dnd-kit') return 'vendor-dnd-kit';
          if (scope === '@radix-ui') return 'vendor-radix';
          // date-fns is shared by the app and by pdfme; without its own chunk
          // Rollup folds it into vendor-pdfme and every page then loads pdfme.
          if (pkg === 'date-fns') return 'vendor-date-fns';
          if (pkg === 'dompurify') return 'vendor-dompurify';
          if (pkg === 'zod') return 'vendor-zod';
          if (pkg === 'clsx' || pkg === 'use-sync-external-store' || pkg === 'react-is') return 'vendor-misc';
          if (scope === '@pdfme') return 'vendor-pdfme';
          if (scope === '@xyflow' || scope === '@dagrejs') return 'vendor-flow';
          if (scope === '@ai-sdk' || pkg === 'ai') return 'vendor-ai';
          if (
            ['react-markdown', 'unified', 'hast', 'mdast'].includes(pkg) ||
            /^(remark|rehype|micromark|mdast|hast|unist|vfile)/.test(pkg)
          ) return 'vendor-markdown';
        },
      },
    },
  },
  server: {
    port: 3000,
    proxy: {
      '/api': {
        target: 'http://localhost:4000',
        changeOrigin: true,
      },
      '/graphql': {
        target: 'http://localhost:4000',
        changeOrigin: true,
      },
    },
  },
});
