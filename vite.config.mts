import { defineConfig } from 'vite';
import { ballast } from '@ballast-js/app/vite';
import { reactRouter } from '@react-router/dev/vite';
import { sentryReactRouter } from '@sentry/react-router/vite';
import { fileURLToPath } from 'node:url';

export default defineConfig((config) => ({
  plugins: [
    ballast(),
    reactRouter(),
    // Instruments the database driver while the server is built (the deployed function can't hook it as it loads), which
    // is what makes queries show up as spans. Source maps are uploaded by the build's own step, see react-router.config.ts.
    sentryReactRouter(
      {
        org: process.env['SENTRY_ORG'],
        project: process.env['SENTRY_PROJECT'],
        authToken: process.env['SENTRY_AUTH_TOKEN'],
        // Not about the app: it would send Sentry a note about the plugin on every start of the dev server and the tests
        telemetry: false,
      },
      config,
    ),
  ],
  resolve: {
    // "~/" is the app directory, so imports don't need long relative paths; see tsconfig.json
    alias: [{ find: /^~\//, replacement: fileURLToPath(new URL('./app/', import.meta.url)) }],
  },
  css: {
    preprocessorOptions: {
      scss: {
        // Bootstrap 4/5 still use @import
        silenceDeprecations: ['import', 'legacy-js-api', 'global-builtin', 'color-functions'],
        quietDeps: true,
      },
    },
  },
  build: {
    sourcemap: true,
  },
  ssr: {
    // The production build bundles every dependency into the server build, as the deployed function expects. (Several, litform
    // among them, can't be loaded by Node as-is because they rely on bundler-style module resolution; in development they go
    // through Vite for the same reason, and everything else is loaded from node_modules as usual.)
    noExternal: config.command === 'build' ? true : [/^@neinteractiveliterature\//],
  },
  server: {
    port: 3042,
  },
}));
