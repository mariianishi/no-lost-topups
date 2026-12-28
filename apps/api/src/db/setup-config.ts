import { err, ok, safeTry, type Result } from "neverthrow";
import { requireVariable } from "../config.js";
import { parseDatabaseLogin, parseDatabaseUrl, type DatabaseLogin } from "./database-url.js";
import { APP_ROLE, OWNER_ROLE, READONLY_ROLE, type RolePasswords } from "./roles.js";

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

// Compared as written, so "localhost" and "127.0.0.1" count as two servers.
function sameServer(
    [variable, server]: [string, string],
    [otherVariable, other]: [string, string],
): Result<void, Error> {
    return server === other ? ok() : err(new Error(`${variable} and ${otherVariable} must name the same server`));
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
        yield* sameServer([ownerVariable, owner.server], [appVariable, app.server]);
        return ok({
            database: app.database,
            server: app.server,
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
        const demo = yield* readDatabaseSettings(env, "DATABASE_OWNER_URL", "DATABASE_URL");
        const test = yield* readDatabaseSettings(env, "TEST_DATABASE_OWNER_URL", "TEST_DATABASE_URL");

        // A role has one password on the whole server, so a second one would replace the first.
        if (demo.ownerPassword !== test.ownerPassword) {
            return err(
                new Error(
                    `DATABASE_OWNER_URL and TEST_DATABASE_OWNER_URL must hold the same password of ${OWNER_ROLE}`,
                ),
            );
        }
        if (demo.appPassword !== test.appPassword) {
            return err(new Error(`DATABASE_URL and TEST_DATABASE_URL must hold the same password of ${APP_ROLE}`));
        }

        const superuserUrl = yield* requireVariable(env, "DATABASE_SUPERUSER_URL");
        const superuser = yield* parseDatabaseUrl(superuserUrl).mapErr(
            (error) => new Error(`DATABASE_SUPERUSER_URL: ${error.message}`),
        );
        // The superuser creates the databases, so they must be on the server it connects to.
        for (const [variable, { server }] of [
            ["DATABASE_URL", demo],
            ["TEST_DATABASE_URL", test],
        ] as const) {
            yield* sameServer(["DATABASE_SUPERUSER_URL", superuser.server], [variable, server]);
        }
        const readonlyPassword = yield* requireVariable(env, "AGENT_READONLY_PASSWORD");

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

////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Types
////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

export interface DatabaseSettings {
    database: string;
    server: string;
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
