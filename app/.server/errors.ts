import { createErrorReporter } from '@ballast-js/errors';

/** Where server code reports errors. It logs them until entry.server.tsx plugs in Sentry, in the deployed function. */
export const errors = createErrorReporter();
