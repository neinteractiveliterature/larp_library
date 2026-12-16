/**
 * Every setting the app reads. `env.ts` validates against this, and `sst.config.ts` creates the secrets and environment
 * from it, so this file must import nothing from the app.
 */
import { defineConfig, deployed, secret, variable } from '@ballast-js/config';
import { z } from 'zod';

export const manifest = defineConfig({
  DATABASE_URL: secret(),
  AWS_S3_BUCKET: deployed().optionalLocally(),
  AWS_REGION: variable(z.string().default('us-east-1')),
  // The public origin of the app, for absolute links in emails
  APP_URL_BASE: deployed(),
  // Local development sends mail to a local SMTP catcher (e.g. Mailpit) instead of SES
  SMTP_URL: variable().optional(),
  // Redirects every outgoing email to one inbox, for non-production stages that really send through SES
  EMAIL_OVERRIDE_RECIPIENT: variable().optional(),
  BETTER_AUTH_SECRET: secret(),
  // Intercode is the only sign-in provider. INTERCODE_URL is the origin of the Intercode instance (e.g.
  // https://www.neilhosting.net); the app id and secret are this app's registered OAuth application there.
  INTERCODE_URL: deployed(),
  INTERCODE_APP_ID: secret(),
  INTERCODE_APP_SECRET: secret(),
  SENTRY_DSN: deployed().optionalLocally(),
  // Set by the Lambda runtime in the deployed web function, and nowhere else
  AWS_LAMBDA_FUNCTION_NAME: variable().optional(),
  SENTRY_DEBUG_LOGGING: variable().optional(),
  NODE_ENV: variable(z.enum(['development', 'production', 'test'])).optional(),
});
