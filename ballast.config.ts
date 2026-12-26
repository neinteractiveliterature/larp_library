import { defineBallast } from '@ballast-js/app/config';
import { auth } from '@ballast-js/auth/plugin';
import { pgDatabase } from '@ballast-js/database/plugin';
import { sentry } from '@ballast-js/errors/sentry/plugin';
import { sesMail } from '@ballast-js/mail/plugin';
import { manifest } from './app/.server/envManifest';

// What the app is built from: see vite.config.mts, the entry files and sst.config.ts, which all read this. It's loaded at
// deploy time, without the app's environment or tsconfig.json's path aliases, so what it imports can't rely on either.
export default defineBallast({
  manifest,
  plugins: [
    // Runs every pending Drizzle migration before the new code is deployed, and builds the database driver into the server
    pgDatabase({ migrator: true }),
    // Loads the session and the signed-in user on every request
    auth({ server: './app/.server/authOptions' }),
    // Lets the functions send through SES
    sesMail(),
    sentry({ client: './app/sentry.client', server: './app/.server/sentry', browserDsn: 'SENTRY_DSN' }),
  ],
});
