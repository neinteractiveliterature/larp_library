import { createMigratorHandler } from '@ballast-js/database/migrator';
import { env } from '~/.server/env';
import { errors } from '~/.server/errors';
import { backfills } from '~/.server/lib/backfills';

// Runs every pending Drizzle migration against DATABASE_URL, in a UTC session, then the backfills for data that has to move
// along with the schema (see ~/.server/lib/backfills). sst.config.ts copies the repo's drizzle/ folder next to this handler in
// the function's deployment package.
export const handler = createMigratorHandler({
  connectionString: env.DATABASE_URL,
  backfills,
  onProblems: (name, problems) => {
    errors.message(`Backfill ${name}: ${problems.length} problem(s)`, { level: 'warning', extra: { problems } });
  },
  onError: (name, error) => {
    console.error(`Backfill ${name} failed:`, error);
    errors.report(error, { tags: { area: 'backfill', backfill: name } });
  },
});
