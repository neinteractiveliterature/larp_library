import { appClient } from '@ballast-js/app/client';
import * as Sentry from '@sentry/react-router';

// Bootstrap's JavaScript attaches to `document` as soon as it's imported, so it's loaded here (browser only) rather
// than in root.tsx, which is also run in Node to produce the static HTML shell.
import 'bootstrap/js/dist/alert';
import 'bootstrap/js/dist/dropdown';

// The settings are built into the deployed bundle by sst.config.ts, so there's no DSN, and nothing is sent, in development.
// Sentry is started before hydrating, so that errors on the first render are reported too.
// Tracing follows page loads and navigations, continuing the server's trace (see entry.server.tsx).
appClient({ sentry: { sdk: Sentry, env: import.meta.env, tracing: true } }).hydrate();
