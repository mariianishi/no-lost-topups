import { expect, test } from "vitest";
import { databaseUrl, operatorUrl } from "../config.js";

const URL_ON_THE_HOST = "postgres://store_app:test-only%40pass@127.0.0.1:5434/store";

test("DATABASE_SERVER replaces the host and port, and keeps user, password and database", () => {
    const url = databaseUrl({ DATABASE_URL: URL_ON_THE_HOST, DATABASE_SERVER: "postgres:5432" });

    expect(url._unsafeUnwrap()).toBe("postgres://store_app:test-only%40pass@postgres:5432/store");
});

test.each<[string, NodeJS.ProcessEnv]>([
    ["without DATABASE_SERVER", {}],
    ["with an empty DATABASE_SERVER", { DATABASE_SERVER: "" }],
])("%s the database URL is DATABASE_URL as it is", (_name, env) => {
    const url = databaseUrl({ ...env, DATABASE_URL: URL_ON_THE_HOST });

    expect(url._unsafeUnwrap()).toBe(URL_ON_THE_HOST);
});

test.each<[string, NodeJS.ProcessEnv]>([
    ["a missing", {}],
    ["an empty", { DATABASE_URL: "" }],
])("%s DATABASE_URL is an error that names the variable", (_name, env) => {
    const url = databaseUrl({ ...env, DATABASE_SERVER: "postgres:5432" });

    expect(url._unsafeUnwrapErr().message).toBe("DATABASE_URL is not set, see .env.example");
});

test.each(["postgres", "postgres:5432/other", "user@postgres:5432", "a host:5432", "db:notaport"])(
    'a DATABASE_SERVER of "%s" is refused, and the error holds no password',
    (server) => {
        const url = databaseUrl({ DATABASE_URL: URL_ON_THE_HOST, DATABASE_SERVER: server });

        expect(url._unsafeUnwrapErr().message).toBe("DATABASE_SERVER must be a host and a port, such as postgres:5432");
    },
);

test("a DATABASE_URL that is not a Postgres URL is refused", () => {
    const url = databaseUrl({ DATABASE_URL: "store", DATABASE_SERVER: "postgres:5432" });

    expect(url._unsafeUnwrapErr().message).toBe("The database URL is not a postgres:// URL");
});

test.each<[string, NodeJS.ProcessEnv]>([
    ["without OPERATOR_URL", {}],
    ["with an empty OPERATOR_URL", { OPERATOR_URL: "" }],
])("%s the operator is at http://127.0.0.1:3001", (_name, env) => {
    expect(operatorUrl(env)).toBe("http://127.0.0.1:3001");
});

test("OPERATOR_URL is the address of the operator", () => {
    expect(operatorUrl({ OPERATOR_URL: "http://127.0.0.1:4001" })).toBe("http://127.0.0.1:4001");
});
