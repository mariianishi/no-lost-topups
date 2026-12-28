import { logger } from "@no-lost-topups/shared/logger";
import { err, ok, ResultAsync, type Result } from "neverthrow";
import postgres from "postgres";
import config from "../config.js";
import { parseDatabaseUrl } from "./database-url.js";
import { wrapError } from "./errors.js";

/** Opens a pool and checks that the server answers. The caller ends the pool. */
export function openDatabase(url: string, poolSize: number = config.database.poolSize): ResultAsync<Database, Error> {
    return parseDatabaseUrl(url).asyncAndThen(({ server }) => {
        const sql = postgres(url, {
            max: poolSize,
            // Or postgres.js would take PGPORT for a URL that names no port.
            port: Number(new URL(url).port || config.database.defaultPort),
            connect_timeout: config.database.connectTimeoutSeconds,
            connection: {
                lock_timeout: config.database.lockTimeoutMs,
                statement_timeout: config.database.statementTimeoutMs,
            },
            // The default prints to the console.
            onnotice: (notice) => {
                logger.debug("database notice", { code: notice.code, notice: notice.message });
            },
        });
        const reachable = async () => {
            try {
                await sql /* sql */ `select 1`;
                return sql;
            } catch (error) {
                await sql.end();
                throw error;
            }
        };
        return ResultAsync.fromPromise(reachable(), wrapError(`Cannot reach the database server at ${server}`));
    });
}

/** Opens a pool, runs the work, and ends the pool whatever the result. */
export function withDatabase<T>(
    url: string,
    work: (sql: Database) => PromiseLike<Result<T, Error>>,
    poolSize?: number,
): ResultAsync<T, Error> {
    return openDatabase(url, poolSize).andThen(
        (sql) => new ResultAsync(Promise.resolve(work(sql)).finally(() => sql.end())),
    );
}

/** Asks the server which database the connection is on, as the URL alone does not prove it. */
function checkDatabaseName(sql: Database, database: string): ResultAsync<void, Error> {
    return ResultAsync.fromPromise(
        sql<{ name: string }[]> /* sql */ `select current_database() as name`,
        wrapError("Cannot read the database name"),
    ).andThen(([row]) =>
        row!.name === database
            ? ok()
            : err(new Error("The server connected to another database than the database URL names")),
    );
}

/**
 * Runs the work only if the server says it is on the database of this name. For what destroys or
 * changes data.
 */
export function withNamedDatabase<T>(
    url: string,
    database: string,
    work: (sql: Database) => PromiseLike<Result<T, Error>>,
): ResultAsync<T, Error> {
    return withDatabase(
        url,
        (sql) => checkDatabaseName(sql, database).andThen(() => new ResultAsync(Promise.resolve(work(sql)))),
        // One connection, so the work runs on the one that was checked.
        1,
    );
}

////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Types
////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

export type Database = postgres.Sql;
export type Transaction = postgres.TransactionSql;
