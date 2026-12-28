import { afterAll, beforeAll, beforeEach, expect, inject, test, vi } from "vitest";
import type { Database } from "../../db/connection.js";
import { resetDatabase } from "../../db/reset.js";
import { connectAsApp, connectAsOwner } from "../../db/test-support/test-database.js";
import { addEvent, addTopup, eventOf, SECRET, settled, silenceLogger } from "../test-support/webhook-fixtures.js";
import { ledgerRows } from "./test-support/ledger-rows.js";

// What index.ts starts is recorded, so the test can stop it and end its pool.
const started = vi.hoisted(() => ({ stops: [] as (() => Promise<unknown>)[] }));

vi.mock("@hono/node-server", () => ({ serve: vi.fn() }));
vi.mock("../processor.js", async (importOriginal) => {
    const original = await importOriginal<typeof import("../processor.js")>();
    return {
        ...original,
        startEventProcessor: (options: Parameters<typeof original.startEventProcessor>[0]) => {
            const stop = original.startEventProcessor(options);
            started.stops.push(async () => {
                await stop();
                await options.database.end();
            });
            return stop;
        },
    };
});

let sql: Database;
let owner: Database;

beforeAll(async () => {
    sql = await connectAsApp();
    owner = await connectAsOwner();
});

beforeEach(async () => {
    (await resetDatabase(owner))._unsafeUnwrap();
    silenceLogger();
});

afterAll(async () => {
    for (const stop of started.stops) await stop();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    (await resetDatabase(owner))._unsafeUnwrap();
    await sql.end();
    await owner.end();
});

test("index.ts processes a saved event at startup, and a later one by its sweep", async () => {
    const before = await addTopup(sql);
    await addEvent(sql, eventOf(before));
    vi.stubEnv("DATABASE_URL", inject("testDatabaseUrl"));
    vi.stubEnv("DATABASE_SERVER", "");
    vi.stubEnv("WEBHOOK_SECRET", SECRET);
    vi.stubEnv("WEBHOOK_TOLERANCE_SECONDS", "");
    vi.stubEnv("WEBHOOK_PROCESS_MAX_ATTEMPTS", "");
    vi.stubEnv("WEBHOOK_PROCESS_RETRY_DELAYS_MS", "");
    // Longer than the wait for the first event, so only the pick-up at startup can process it.
    vi.stubEnv("WEBHOOK_SWEEP_INTERVAL_MS", "6000");

    await import("../../index.js");
    await settled(owner);

    expect(started.stops).toHaveLength(1);
    expect(await ledgerRows(owner)).toMatchObject([{ topup_id: before.id }]);

    const after = await addTopup(sql);
    await addEvent(sql, eventOf(after));
    await vi.waitFor(async () => expect(await ledgerRows(owner)).toHaveLength(2), {
        timeout: 15_000,
        interval: 100,
    });

    expect((await ledgerRows(owner)).map((entry) => entry.topup_id)).toEqual([before.id, after.id]);
}, 30_000);
