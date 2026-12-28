import { err, ok, type Result } from "neverthrow";
import { parseDatabaseUrl } from "./db/database-url.js";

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

// Where docker-compose.yml publishes the mock operator on the host.
const DEFAULT_OPERATOR_URL = "http://127.0.0.1:3001";

export function operatorUrl(env: NodeJS.ProcessEnv): string {
    return env.OPERATOR_URL || DEFAULT_OPERATOR_URL;
}
