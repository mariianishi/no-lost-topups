import { describe, expect, test } from "vitest";
import { checkTestDatabaseUrl } from "../test-database-guard.js";
import { openTestDatabase } from "../test-support/test-database.js";

const server = "postgres://app:test-only-password@127.0.0.1:5434";

describe("test database guard", () => {
    test("accepts a database whose name ends with _test", () => {
        const result = checkTestDatabaseUrl(`${server}/store_test`);

        expect(result._unsafeUnwrap()).toEqual({ database: "store_test", server: "127.0.0.1:5434" });
    });

    test.each(["store", "store_test_copy", "test"])("rejects the database %s", (database) => {
        const { message } = checkTestDatabaseUrl(`${server}/${database}`)._unsafeUnwrapErr();

        expect(message).toBe(`Refusing the database "${database}": its name does not end with _test`);
    });

    // Port 1: a connection attempt would fail with another message.
    test.each(["store_app", "store_owner"])(
        "refuses a database of %s that is not a test database before connecting",
        async (role) => {
            const url = `postgres://${role}:test-only-password@127.0.0.1:1/store`;

            const { message } = (await openTestDatabase(url))._unsafeUnwrapErr();

            expect(message).toBe('Refusing the database "store": its name does not end with _test');
        },
    );

    test.each([server, `${server}/`, "not a url test-only-password_test"])(
        "rejects a URL with no database name, without repeating it: %s",
        (url) => {
            const { message } = checkTestDatabaseUrl(url)._unsafeUnwrapErr();

            expect(message).not.toContain("test-only-password");
        },
    );
});
