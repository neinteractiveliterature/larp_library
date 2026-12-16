import { createMigratorHandler } from '@ballast-js/database/migrator';
import { env } from '~/.server/env';

// Runs every pending Drizzle migration against DATABASE_URL, in a UTC session. sst.config.ts copies the repo's drizzle/
// folder next to this handler in the function's deployment package.
export const handler = createMigratorHandler({ connectionString: env.DATABASE_URL });
