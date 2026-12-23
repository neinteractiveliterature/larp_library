import type { SentryAppClientOptions } from '@ballast-js/errors/sentry/client';
import * as Sentry from '@sentry/react-router';

// The settings are built into the deployed bundle by sst.config.ts, so there's no DSN, and nothing is sent, in development.
// Sentry is started before hydrating, so that errors on the first render are reported too.
// Tracing follows page loads and navigations, continuing the server's trace (see .server/sentry.ts).
export default { sdk: Sentry, env: import.meta.env, tracing: true } satisfies SentryAppClientOptions;
