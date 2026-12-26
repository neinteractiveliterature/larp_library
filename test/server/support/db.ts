import { createPgTestDatabase } from '@ballast-js/database/pg/testing';
import * as schema from '~/.server/db/schema';

// The database tests' harness: a database per Vitest worker (named after TEST_DATABASE_URL's, which vitest.config.mts
// sets), one never-committed transaction per test file, and a savepoint per test. A test file whose code under test
// calls db.transaction() must call stubDbTransactions().
export const { db, setupDb, teardownDb, resetDb, rollbackDb, stubDbTransactions } = createPgTestDatabase({ schema });
