// GET /history: the balance and a page of top-ups and orders, newest first.
import { logger } from "@no-lost-topups/shared/logger";
import { Hono } from "hono";
import { ok, ResultAsync, safeTry } from "neverthrow";
import config from "../config.js";
import type { Database } from "../db/connection.js";
import { toError } from "../db/errors.js";
import { readOperations, type Listed, type Operation, type Position } from "../db/history.js";
import { getBalance } from "../db/ledger.js";
import { DEMO_BUYER_ID } from "../db/seed.js";
import { readCursor, writeCursor } from "./cursor.js";

/** The first `size` of the operations, and the cursor to the next page if there are more. */
function toPage(listed: Listed[], size: number): Pick<History, "operations" | "next_cursor"> {
    const shown = listed.slice(0, size);
    const last = listed.length > size ? shown.at(-1) : undefined;
    return {
        operations: shown.map(({ operation }) => operation),
        next_cursor: last ? writeCursor(last.position) : null,
    };
}

/** Reads the balance and the page from one snapshot of the database, so the two agree. */
function readHistory(database: Database, after: Position | undefined): ResultAsync<History, Error> {
    const { pageSize } = config.history;
    const snapshot = database.begin("isolation level repeatable read read only", async (tx) => {
        const read = await safeTry(async function* () {
            const balance = yield* getBalance(tx, DEMO_BUYER_ID);
            // One operation more than a page says whether another page follows.
            const listed = yield* readOperations(tx, DEMO_BUYER_ID, { after, limit: pageSize + 1 });
            return ok({ balance_cents: balance, ...toPage(listed, pageSize) });
        });
        // A throw is what rolls the transaction back.
        if (read.isErr()) throw read.error;
        return read.value;
    });
    return ResultAsync.fromPromise(snapshot, toError);
}

export function getHistory({ database }: HistoryOptions): Hono {
    const app = new Hono();

    app.get("/history", async (context) => {
        const startedAt = performance.now();
        const duration = () => Math.round(performance.now() - startedAt);
        const cursor = context.req.query("cursor");
        const after = cursor === undefined ? ok(undefined) : readCursor(cursor);
        if (after.isErr()) {
            logger.warn("history request failed", { error: "invalid_request", duration_ms: duration() });
            return context.json({ error: "invalid_request" }, 400);
        }

        return readHistory(database, after.value).match(
            (history) => {
                logger.info("history read", { count: history.operations.length, duration_ms: duration() });
                return context.json(history);
            },
            ({ message }) => {
                logger.error("history request failed", {
                    error: "internal_error",
                    reason: message,
                    duration_ms: duration(),
                });
                return context.json({ error: "internal_error" }, 500);
            },
        );
    });

    return app;
}

////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Types
////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

export interface HistoryOptions {
    database: Database;
}

interface History {
    balance_cents: number;
    operations: Operation[];
    next_cursor: string | null;
}
