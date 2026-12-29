import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { createApp } from "../../app.js";
import type { Database } from "../../db/connection.js";
import { resetDatabase } from "../../db/reset.js";
import { APP_ROLE } from "../../db/roles.js";
import { connectAsApp, connectAsOwner } from "../../db/test-support/test-database.js";
import { logged, SETTINGS, silenceLogger } from "../../webhooks/test-support/webhook-fixtures.js";

// The app runs as store_app. The owner changes a price, and revokes what makes the read fail.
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

afterEach(async () => {
    vi.restoreAllMocks();
    await owner /* sql */ `grant select on catalog_item to ${owner(APP_ROLE)}`;
});

afterAll(async () => {
    (await resetDatabase(owner))._unsafeUnwrap();
    await sql.end();
    await owner.end();
});

/** Sends GET /catalog to an app of its own. */
async function get() {
    // The catalog calls no operator.
    const app = createApp({ database: sql, operatorUrl: "http://127.0.0.1:1", webhook: SETTINGS });
    const response = await app.request("/catalog");
    const body: unknown = await response.json().catch(() => undefined);
    return { status: response.status, body };
}

const item = (id: string, name: string, price_cents: number) => ({ id, name, price_cents });

describe("GET /catalog", () => {
    test("answers the items with their prices, ordered by id", async () => {
        expect(await get()).toEqual({
            status: 200,
            body: {
                items: [
                    item("headphones", "Headphones", 8000),
                    item("keyboard", "Keyboard", 8000),
                    item("phone-case", "Phone case", 3000),
                ],
            },
        });
    });

    test("answers the price that the database holds now", async () => {
        await get();
        await owner /* sql */ `update catalog_item set price_cents = 8100 where id = 'headphones'`;

        const { body } = await get();

        expect(body).toMatchObject({ items: [item("headphones", "Headphones", 8100), {}, {}] });
    });

    test("answers 500 internal_error while the items cannot be read, and 200 once they can", async () => {
        await owner /* sql */ `revoke select on catalog_item from ${owner(APP_ROLE)}`;

        expect(await get()).toEqual({ status: 500, body: { error: "internal_error" } });
        expect(logged("error", "catalog request failed")).toHaveLength(1);

        await owner /* sql */ `grant select on catalog_item to ${owner(APP_ROLE)}`;
        expect((await get()).status).toBe(200);
    });
});
