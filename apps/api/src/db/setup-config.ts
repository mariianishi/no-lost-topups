import { err, ok, safeTry, type Result } from 'neverthrow';
import { requireVariable } from '../config.js';
import { parseDatabaseLogin, parseDatabaseUrl, type DatabaseLogin } from './database-url.js';
import { APP_ROLE, OWNER_ROLE, READONLY_ROLE, type RolePasswords } from './roles.js';

export interface DatabaseSettings {
  database: string;
  ownerUrl: string;
  appUrl: string;
  ownerPassword: string;
  appPassword: string;
}

export interface SetupConfig {
  superuserUrl: string;
  demo: DatabaseSettings;
  test: DatabaseSettings;
  passwords: RolePasswords;
}

function readLogin(
  env: NodeJS.ProcessEnv,
  variable: string,
  role: string,
): Result<DatabaseLogin & { url: string }, Error> {
  return requireVariable(env, variable).andThen((url) =>
    parseDatabaseLogin(url)
      .mapErr((error) => new Error(`${variable}: ${error.message}`))
      .andThen((login) =>
        login.user === role
          ? ok({ ...login, url })
          : err(new Error(`${variable} must log in as ${role}, see .env.example`)),
      ),
  );
}

/** The two URLs of one database: the one of the owner and the one of the app. */
export function readDatabaseSettings(
  env: NodeJS.ProcessEnv,
  ownerVariable: string,
  appVariable: string,
): Result<DatabaseSettings, Error> {
  return safeTry(function* () {
    const app = yield* readLogin(env, appVariable, APP_ROLE);
    const owner = yield* readLogin(env, ownerVariable, OWNER_ROLE);
    // Or setup would prepare, and reset would empty, another database than the app uses.
    if (owner.database !== app.database) {
      return err(new Error(`${ownerVariable} and ${appVariable} must name the same database`));
    }
    return ok({
      database: app.database,
      ownerUrl: owner.url,
      appUrl: app.url,
      ownerPassword: owner.password,
      appPassword: app.password,
    });
  });
}

/** Everything that setup needs, checked before anything connects. */
export function readSetupConfig(env: NodeJS.ProcessEnv): Result<SetupConfig, Error> {
  return safeTry(function* () {
    const demo = yield* readDatabaseSettings(env, 'DATABASE_OWNER_URL', 'DATABASE_URL');
    const test = yield* readDatabaseSettings(env, 'TEST_DATABASE_OWNER_URL', 'TEST_DATABASE_URL');

    // A role has one password on the whole server, so a second one would replace the first.
    if (demo.ownerPassword !== test.ownerPassword) {
      return err(
        new Error(
          `DATABASE_OWNER_URL and TEST_DATABASE_OWNER_URL must hold the same password of ${OWNER_ROLE}`,
        ),
      );
    }
    if (demo.appPassword !== test.appPassword) {
      return err(
        new Error(`DATABASE_URL and TEST_DATABASE_URL must hold the same password of ${APP_ROLE}`),
      );
    }

    const superuserUrl = yield* requireVariable(env, 'DATABASE_SUPERUSER_URL');
    yield* parseDatabaseUrl(superuserUrl).mapErr(
      (error) => new Error(`DATABASE_SUPERUSER_URL: ${error.message}`),
    );
    const readonlyPassword = yield* requireVariable(env, 'AGENT_READONLY_PASSWORD');

    return ok({
      superuserUrl,
      demo,
      test,
      passwords: {
        [OWNER_ROLE]: demo.ownerPassword,
        [APP_ROLE]: demo.appPassword,
        [READONLY_ROLE]: readonlyPassword,
      },
    });
  });
}
