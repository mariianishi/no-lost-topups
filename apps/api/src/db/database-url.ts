import { err, ok, Result } from 'neverthrow';

export interface DatabaseAddress {
  database: string;
  /** Host and port, safe to log: it holds no credentials. */
  server: string;
}

// Without "//", everything after the scheme would be read as the database name.
const SCHEME = /^postgres(ql)?:\/\//i;
// The first "/", "?" or "#" ends the host part. One of them left unencoded in a password makes the
// start of the password a host, and the rest of it, with its "@", a database name.
const AT_AFTER_HOST = /:\/\/[^/?#]*[/?#].*@/s;

/** Reads a Postgres URL. No error message repeats any of it, because it holds a password. */
export function parseDatabaseUrl(url: string): Result<DatabaseAddress, Error> {
  const notPostgres = 'The database URL is not a postgres:// URL';
  if (!SCHEME.test(url)) return err(new Error(notPostgres));
  // Checked on the text as written, because parsing drops ".." segments and what they hold.
  if (AT_AFTER_HOST.test(url)) {
    return err(
      new Error(
        'The database URL has an "@" after its host: in a password write "/" as %2F, "?" as %3F ' +
          'and "#" as %23, and anywhere after the host write "@" as %40',
      ),
    );
  }
  const parsed = URL.parse(url);
  if (!parsed) return err(new Error(notPostgres));
  const database = parsed.pathname.slice(1);
  if (!database) return err(new Error('The database URL has no database name'));
  return ok({ database, server: parsed.host });
}

export interface DatabaseLogin extends DatabaseAddress {
  user: string;
  password: string;
}

function percentDecode(text: string): Result<string, Error> {
  try {
    return ok(decodeURIComponent(text));
  } catch {
    return err(new Error('The database URL has a "%" that encodes nothing: write "%" as %25'));
  }
}

/** Also reads who logs in, for setup, which gives each role the password of its URL. */
export function parseDatabaseLogin(url: string): Result<DatabaseLogin, Error> {
  return parseDatabaseUrl(url).andThen((address) => {
    const { username, password, searchParams } = new URL(url);
    // postgres.js would log in with these instead of the ones before the host.
    if (searchParams.has('user') || searchParams.has('password')) {
      return err(
        new Error('The database URL names a user or password as a parameter, not before its host'),
      );
    }
    if (!password) return err(new Error('The database URL has no password'));
    return Result.combine([percentDecode(username), percentDecode(password)]).map(
      ([user, secret]) => ({ ...address, user, password: secret }),
    );
  });
}

/** The same server and user, on the maintenance database that every Postgres has. */
export function maintenanceUrl(url: string): string {
  const maintenance = new URL(url);
  maintenance.pathname = '/postgres';
  // These would override the path.
  maintenance.searchParams.delete('database');
  maintenance.searchParams.delete('dbname');
  return maintenance.href;
}
