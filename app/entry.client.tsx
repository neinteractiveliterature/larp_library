import { skipRoutineErrors } from '@ballast-js/errors/react-router';
import * as Sentry from '@sentry/react-router';
import { startTransition, StrictMode } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { HydratedRouter } from 'react-router/dom';

// Bootstrap's JavaScript attaches to `document` as soon as it's imported, so it's loaded here (browser only) rather
// than in root.tsx, which is also run in Node to produce the static HTML shell.
import 'bootstrap/js/dist/alert';
import 'bootstrap/js/dist/dropdown';

// The settings are built into the deployed bundle by sst.config.ts, so there's no DSN, and nothing is sent, in development.
// Started before hydrating, so that errors on the first render are reported too.
Sentry.init({
  dsn: import.meta.env.VITE_SENTRY_DSN,
  environment: import.meta.env.VITE_SENTRY_ENVIRONMENT,
  release: import.meta.env.VITE_SENTRY_RELEASE,
});

startTransition(() => {
  hydrateRoot(
    document,
    <StrictMode>
      <HydratedRouter onError={skipRoutineErrors(Sentry.sentryOnError)} />
    </StrictMode>,
  );
});
