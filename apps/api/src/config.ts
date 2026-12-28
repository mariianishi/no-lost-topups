import { fileURLToPath } from "node:url";
import { err, ok, type Result } from "neverthrow";
import { parseDatabaseUrl } from "./db/database-url.js";

/** The settings of the API that are fixed in code. The functions below read the others. */
const config = {
    port: 3000,
    database: {
        poolSize: 10,
        // A stuck transaction makes the others fail fast instead of piling up.
        lockTimeoutMs: 2_000,
        statementTimeoutMs: 5_000,
        connectTimeoutSeconds: 5,
        // For a database URL that names no port.
        defaultPort: 5432,
    },
    operator: {
        // Where docker-compose.yml publishes the mock operator on the host.
        defaultUrl: "http://127.0.0.1:3001",
        paymentsPath: "/payments",
        resetPath: "/reset",
        callAttempts: 3,
        callTimeoutMs: 2_000,
        resetTimeoutMs: 5_000,
    },
    paths: {
        // The same relative path from the sources and from the build.
        migrationsDirectory: new URL("../migrations/", import.meta.url),
        // The .env file of the repository, which the test setup loads.
        envFile: fileURLToPath(new URL("../../../.env", import.meta.url)),
    },
} as const;

export default config;

export function requireVariable(env: NodeJS.ProcessEnv, name: string): Result<string, Error> {
    const value = env[name];
    return value ? ok(value) : err(new Error(`${name} is not set, see .env.example`));
}

/** The URL with another host and port, and the same user, password and database. */
function onServer(url: string, server: string): Result<string, Error> {
    return parseDatabaseUrl(url).andThen(() => {
        const moved = new URL(url);
        moved.host = server;
        // The URL ignores what it cannot take as a host, so the result is read again.
        const read = parseDatabaseUrl(moved.href);
        return read.isOk() && read.value.server === server
            ? ok(moved.href)
            : err(new Error("DATABASE_SERVER must be a host and a port, such as postgres:5432"));
    });
}

/**
 * DATABASE_URL, on the host and port of DATABASE_SERVER when it is set. Inside the Compose network
 * the database server has another address than the one that .env holds, which is for the host.
 */
export function databaseUrl(env: NodeJS.ProcessEnv): Result<string, Error> {
    return requireVariable(env, "DATABASE_URL").andThen((url) =>
        env.DATABASE_SERVER ? onServer(url, env.DATABASE_SERVER) : ok(url),
    );
}

export function operatorUrl(env: NodeJS.ProcessEnv): string {
    return env.OPERATOR_URL || config.operator.defaultUrl;
}
