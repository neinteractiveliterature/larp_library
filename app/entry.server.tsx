import { appServer } from '@ballast-js/app/server';
import * as Sentry from '@sentry/react-router';
import { env } from '~/.server/env';
import { errors } from '~/.server/errors';

const server = appServer({
  errors,
  sentry: {
    sdk: Sentry,
    // Only in the deployed function (where AWS_LAMBDA_FUNCTION_NAME is set): not in development or tests, which have no DSN
    // worth reporting to.
    init:
      env.SENTRY_DSN && env.AWS_LAMBDA_FUNCTION_NAME
        ? {
            dsn: env.SENTRY_DSN,
            tracesSampleRate: 1.0,
            // The spans of database queries carry the statement, but not the values bound to it
            dataCollection: { databaseQueryData: false },
            debug: !!env.SENTRY_DEBUG_LOGGING,
          }
        : undefined,
    // Loader, action and middleware spans, linked to the browser's trace (see entry.client.tsx)
    tracing: true,
  },
});

// React Router reads these by name. Take all three: `instrumentations` holds each response until the report is sent,
// before the Lambda can freeze.
export const { handleError, instrumentations, streamTimeout } = server;

export default server.handleRequest;
