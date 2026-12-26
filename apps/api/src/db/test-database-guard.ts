import { err, ok, type Result } from 'neverthrow';
import { parseDatabaseUrl, type DatabaseAddress } from './database-url.js';

export function checkTestDatabaseName(database: string): Result<string, Error> {
  if (database.endsWith('_test')) return ok(database);
  return err(new Error(`Refusing the database "${database}": its name does not end with _test`));
}

/** Refuses a URL that tests must not write to, before anything connects to it. */
export function checkTestDatabaseUrl(url: string): Result<DatabaseAddress, Error> {
  return parseDatabaseUrl(url).andThen((address) =>
    checkTestDatabaseName(address.database).map(() => address),
  );
}
