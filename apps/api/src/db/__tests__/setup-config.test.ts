import { inspect } from "node:util";
import { describe, expect, test } from "vitest";
import { readDatabaseSettings, readSetupConfig } from "../setup-config.js";

const SERVER = "127.0.0.1:5434";

const VARIABLES = {
    DATABASE_SUPERUSER_URL: `postgres://postgres:test-only-super@${SERVER}/postgres`,
    DATABASE_URL: `postgres://store_app:test-only-app%40pw@${SERVER}/store`,
    DATABASE_OWNER_URL: `postgres://store_owner:test-only-owner@${SERVER}/store`,
    TEST_DATABASE_URL: `postgres://store_app:test-only-app%40pw@${SERVER}/store_test`,
    TEST_DATABASE_OWNER_URL: `postgres://store_owner:test-only-owner@${SERVER}/store_test`,
    AGENT_READONLY_PASSWORD: "test-only-read",
};

function refusal(variables: NodeJS.ProcessEnv): string {
    const error = readSetupConfig(variables)._unsafeUnwrapErr();
    expect(inspect(error)).not.toContain("test-only");
    return error.message;
}

test("the role passwords come from the URLs, decoded", () => {
    const config = readSetupConfig(VARIABLES)._unsafeUnwrap();

    expect(config.passwords).toEqual({
        store_owner: "test-only-owner",
        store_app: "test-only-app@pw",
        agent_readonly: "test-only-read",
    });
    expect(config.demo).toMatchObject({ database: "store", appUrl: VARIABLES.DATABASE_URL });
    expect(config.test).toMatchObject({
        database: "store_test",
        ownerUrl: VARIABLES.TEST_DATABASE_OWNER_URL,
    });
});

test.each(Object.keys(VARIABLES))("a missing %s is named", (variable) => {
    expect(refusal({ ...VARIABLES, [variable]: "" })).toBe(`${variable} is not set, see .env.example`);
});

describe("setup refuses", () => {
    test.each([
        ["DATABASE_URL", "store_app", "store_owner"],
        ["TEST_DATABASE_URL", "store_app", "postgres"],
        ["DATABASE_OWNER_URL", "store_owner", "store_app"],
        ["TEST_DATABASE_OWNER_URL", "store_owner", "postgres"],
    ])("%s that does not log in as %s", (variable, role, other) => {
        const url = `postgres://${other}:test-only-pw@${SERVER}/store_test`;

        expect(refusal({ ...VARIABLES, [variable]: url })).toBe(`${variable} must log in as ${role}, see .env.example`);
    });

    test.each([
        ["no password", `postgres://store_app@${SERVER}/store`],
        ["a user parameter", `${VARIABLES.DATABASE_URL}?user=postgres`],
        ["a password parameter", `${VARIABLES.DATABASE_URL}?password=test-only-other`],
        ['a "%" that encodes nothing', `postgres://store_app:test-only%zz@${SERVER}/store`],
    ])("a URL with %s", (_name, url) => {
        expect(refusal({ ...VARIABLES, DATABASE_URL: url })).toContain("DATABASE_URL: The database URL");
    });

    test("an owner URL of another database than the app URL", () => {
        expect(refusal({ ...VARIABLES, DATABASE_OWNER_URL: VARIABLES.TEST_DATABASE_OWNER_URL })).toBe(
            "DATABASE_OWNER_URL and DATABASE_URL must name the same database",
        );
    });

    test.each(["127.0.0.1:1", "localhost:5434", "other:5434"])(
        "an owner URL on %s, when the app URL is on another server",
        (other) => {
            const url = `postgres://store_owner:test-only-owner@${other}/store`;

            expect(refusal({ ...VARIABLES, DATABASE_OWNER_URL: url })).toBe(
                "DATABASE_OWNER_URL and DATABASE_URL must name the same server",
            );
        },
    );

    test("a superuser URL on another server than the app URL", () => {
        const url = "postgres://postgres:test-only-super@127.0.0.1:1/postgres";

        expect(refusal({ ...VARIABLES, DATABASE_SUPERUSER_URL: url })).toBe(
            "DATABASE_SUPERUSER_URL and DATABASE_URL must name the same server",
        );
    });

    test("a test database on another server than the superuser URL", () => {
        const moved = {
            TEST_DATABASE_URL: VARIABLES.TEST_DATABASE_URL.replace(SERVER, "127.0.0.1:1"),
            TEST_DATABASE_OWNER_URL: VARIABLES.TEST_DATABASE_OWNER_URL.replace(SERVER, "127.0.0.1:1"),
        };

        expect(refusal({ ...VARIABLES, ...moved })).toBe(
            "DATABASE_SUPERUSER_URL and TEST_DATABASE_URL must name the same server",
        );
    });

    test.each([
        ["TEST_DATABASE_URL", "store_app", "DATABASE_URL and TEST_DATABASE_URL"],
        ["TEST_DATABASE_OWNER_URL", "store_owner", "DATABASE_OWNER_URL and TEST_DATABASE_OWNER_URL"],
    ])("a second password for one role, in %s", (variable, role, pair) => {
        const url = `postgres://${role}:test-only-second@${SERVER}/store_test`;

        expect(refusal({ ...VARIABLES, [variable]: url })).toBe(`${pair} must hold the same password of ${role}`);
    });
});

test("one database is read without the variables of the other", () => {
    const { DATABASE_URL, DATABASE_OWNER_URL } = VARIABLES;

    const settings = readDatabaseSettings({ DATABASE_URL, DATABASE_OWNER_URL }, "DATABASE_OWNER_URL", "DATABASE_URL");

    expect(settings._unsafeUnwrap().ownerUrl).toBe(DATABASE_OWNER_URL);
});
