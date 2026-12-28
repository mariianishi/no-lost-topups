// pnpm run db:reset: removes every data row of the database the app uses, and seeds it again.
// It connects as the owner, because the app can delete nothing.
import { logger } from '@no-lost-topups/shared/logger';
import { ok, safeTry } from 'neverthrow';
import { withNamedDatabase } from '../db/connection.js';
import { resetDatabase } from '../db/reset.js';
import { readDatabaseSettings } from '../db/setup-config.js';

const result = await safeTry(async function* () {
  const { ownerUrl, database } = yield* readDatabaseSettings(
    process.env,
    'DATABASE_OWNER_URL',
    'DATABASE_URL',
  );
  yield* withNamedDatabase(ownerUrl, database, resetDatabase);
  logger.info('database reset', { database });
  return ok();
});

if (result.isErr()) {
  logger.error('database reset failed', result.error);
  process.exitCode = 1;
}
