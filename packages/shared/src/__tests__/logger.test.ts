import { once } from "node:events";
import { Writable } from "node:stream";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { transports } from "winston";
import { logger } from "../logger.js";

// A second transport on the real logger, so the tests read the lines it really writes.
let output = "";
const capture = new transports.Stream({
    stream: new Writable({
        write(chunk: Buffer, _encoding, done) {
            output += chunk.toString();
            done();
        },
    }),
});
const consoleTransports = [...logger.transports];

beforeAll(() => {
    for (const transport of consoleTransports) transport.silent = true;
    logger.add(capture);
});

afterAll(() => {
    logger.remove(capture);
    for (const transport of consoleTransports) transport.silent = false;
});

beforeEach(() => {
    output = "";
});

/** Runs one log call and returns the only line it wrote, as raw text and as parsed JSON. */
async function written(log: () => void) {
    const logged = once(capture, "logged");
    log();
    await logged;
    expect(output.endsWith("\n")).toBe(true);
    const lines = output.trimEnd().split("\n");
    expect(lines).toHaveLength(1);
    return { line: output, entry: JSON.parse(output) as Record<string, unknown> };
}

describe("logger output", () => {
    test("writes one JSON line with a timestamp, level, message and the given fields", async () => {
        const fields = {
            event_id: "evt-1",
            amount_cents: 5000,
            operator_url: "http://operator:3001/payments",
        };

        const { entry } = await written(() => logger.info("topup", fields));

        expect(entry).toEqual({
            ...fields,
            level: "info",
            message: "topup",
            timestamp: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/) as string,
        });
    });
});

describe("logger redaction", () => {
    test.each([
        ["secret", "test-only-secret"],
        ["webhookSecret", "test-only-webhook-secret"],
        ["signature", "test-only-signature"],
        ["password", "test-only-password"],
        ["token", "test-only-token"],
        ["Authorization", "Bearer test-only-authorization"],
        ["cookie", "session=test-only-cookie"],
        ["database_url", "postgres://app:test-only-db@localhost:5432/store_test"],
        ["connection_string", "postgres://app:test-only-conn@localhost:5432/store_test"],
    ])("redacts the field %s", async (name, value) => {
        const { line, entry } = await written(() => logger.info("call", { [name]: value }));

        expect(entry[name]).toBe("[redacted]");
        expect(line).not.toContain("test-only");
    });

    test.each(["PASSWORD", "X-Webhook-Signature", "Set-Cookie", "ConnectionString"])(
        "matches the name %s regardless of case and separators",
        async (name) => {
            const { line, entry } = await written(() => logger.info("call", { [name]: "test-only-value" }));

            expect(entry[name]).toBe("[redacted]");
            expect(line).not.toContain("test-only");
        },
    );

    test("redacts inside nested objects and arrays and keeps the other fields", async () => {
        const { line, entry } = await written(() =>
            logger.info("call", {
                request: { authorization: "test-only-nested", method: "POST" },
                attempts: [{ authorization: "test-only-in-array", attempt: 1 }, "plain", 2, null],
            }),
        );

        expect(entry.request).toEqual({ authorization: "[redacted]", method: "POST" });
        expect(entry.attempts).toEqual([{ authorization: "[redacted]", attempt: 1 }, "plain", 2, null]);
        expect(line).not.toContain("test-only");
    });

    test.each([
        ["a user and password", "databaseUrl", "postgres://app:test-only@db:5432/store_test"],
        ["a user without a password", "DATABASE_URL", "http://test-only@operator:3001"],
        ["a password parameter", "database_url", "postgres://db/store_test?password=test-only"],
        ["a token parameter", "callback_url", "http://api:3000/webhooks?access_token=test-only"],
        ["a form that does not parse", "database_url", "postgres://app:test-only@db1:1,db2:2/store"],
    ])("redacts a url that holds %s", async (_case, name, value) => {
        const { line, entry } = await written(() => logger.info("call", { [name]: value }));

        expect(entry[name]).toBe("[redacted]");
        expect(line).not.toContain("test-only");
    });

    test("redacts URL objects and lists of urls that hold credentials", async () => {
        const { line, entry } = await written(() =>
            logger.info("call", {
                database_url: new URL("postgres://app:test-only@db:5432/store_test"),
                replica_url: ["postgres://app:test-only@replica:5432/store_test", "/health"],
                operator_url: new URL("http://operator:3001/payments"),
            }),
        );

        expect(entry.database_url).toBe("[redacted]");
        expect(entry.replica_url).toEqual(["[redacted]", "/health"]);
        expect(entry.operator_url).toBe("http://operator:3001/payments");
        expect(line).not.toContain("test-only");
    });

    test("does not change the object the caller passed", async () => {
        const fields = { password: "test-only", nested: { token: "test-only" } };
        const info = { level: "info", message: "call", secret: "test-only" };

        await written(() => logger.info("call", fields));
        output = "";
        const { line } = await written(() => logger.info(info));

        expect(fields).toEqual({ password: "test-only", nested: { token: "test-only" } });
        expect(info.secret).toBe("test-only");
        expect(line).not.toContain("test-only");
    });

    test("redacts fields a child logger adds to every line", async () => {
        const child = logger.child({ buyer_id: "buyer-1", token: "test-only" });

        const { line, entry } = await written(() => child.info("call"));

        expect(entry).toMatchObject({ buyer_id: "buyer-1", token: "[redacted]" });
        expect(line).not.toContain("test-only");
    });

    test("writes a line for an object that refers to itself", async () => {
        const order: Record<string, unknown> = { order_id: "order-1", secret: "test-only" };
        order.self = order;

        const { line, entry } = await written(() => logger.info("call", { order }));

        expect(entry.order).toEqual({
            order_id: "order-1",
            secret: "[redacted]",
            self: "[Circular]",
        });
        expect(line).not.toContain("test-only");
    });
});

describe("logger errors", () => {
    test("writes the message and stack of an Error passed alone", async () => {
        const error = new Error("operator timeout");
        const { message, stack } = error;

        const { entry } = await written(() => logger.error(error));

        expect(entry).toMatchObject({ level: "error", message: "operator timeout", stack });
        expect(entry.stack).toContain("logger.test.ts");
        expect(error.message).toBe(message);
        expect(error.stack).toBe(stack);
    });

    test("writes the message and stack of an Error passed in a field", async () => {
        const error = new Error("operator timeout");

        const { entry } = await written(() => logger.error("x", { error }));

        expect(entry).toMatchObject({
            message: "x",
            error: { message: "operator timeout", stack: error.stack },
        });
    });

    test("writes the stack of an Error without a message", async () => {
        const error = new Error();

        const { entry } = await written(() => logger.error(error));

        expect(entry).toMatchObject({ level: "error", message: "", stack: error.stack });
        expect(entry.stack).toContain("logger.test.ts");
    });

    test("writes the errors an AggregateError holds", async () => {
        const refused = new Error("connect refused");
        const error = new AggregateError([refused]);

        const { entry } = await written(() => logger.error(error));

        expect(entry).toMatchObject({
            stack: error.stack,
            errors: [{ message: "connect refused", stack: refused.stack }],
        });
    });

    test("redacts the other fields of an Error by name and keeps the rest", async () => {
        const error = Object.assign(new Error("rejected"), {
            code: "E_REJECTED",
            signature: "test-only-signature",
        });

        const { line, entry } = await written(() => logger.error("x", { error }));

        expect(entry.error).toMatchObject({ code: "E_REJECTED", signature: "[redacted]" });
        expect(line).not.toContain("test-only");
    });

    test("writes a line for an Error that is its own cause", async () => {
        const error = new Error("loop");
        error.cause = error;

        const { entry } = await written(() => logger.error("x", { error }));

        expect(entry.error).toMatchObject({ message: "loop", cause: "[Circular]" });
    });

    test("writes the stack of an Error logged by a child logger", async () => {
        const child = logger.child({ buyer_id: "buyer-1" });
        const error = new Error("operator timeout password=test-only");

        const { line, entry } = await written(() => child.error(error));

        expect(entry).toMatchObject({
            buyer_id: "buyer-1",
            message: "operator timeout password=[redacted]",
        });
        expect(entry.stack).toContain("logger.test.ts");
        expect(line).not.toContain("test-only");
    });
});

describe("logger redaction of Error text", () => {
    const text = [
        "connect failed",
        "http://operator:3001/payments",
        "postgres://app:test-only-url@db:5432/store_test",
        "http://api:3000/webhooks?access_token=test-only-query&attempt=2",
        "password=test-only-kv",
        "Bearer test-only-bearer",
    ].join(" ");

    const inMessage = () => new Error(text);
    const inStackOnly = () => {
        const error = new Error("connect failed http://operator:3001/payments");
        error.stack = `${error.stack}\n    at postgres://app:test-only-url@db:5432/store_test`;
        return error;
    };

    const calls: [string, (error: Error) => void][] = [
        ["logger.error(err)", (error) => logger.error(error)],
        ["logger.error('x', { error: err })", (error) => logger.error("x", { error })],
        ["logger.error('x', err)", (error) => logger.error("x", error)],
        ["the cause of another Error", (cause) => logger.error(new Error("outer", { cause }))],
    ];

    describe.each([
        ["in the message", inMessage],
        ["in the stack only", inStackOnly],
    ])("with secrets %s", (_where, make) => {
        test.each(calls)("writes none of them for %s", async (_case, log) => {
            const error = make();
            const { message, stack } = error;

            const { line } = await written(() => log(error));

            expect(line).not.toContain("test-only");
            expect(line).toContain("connect failed");
            expect(line).toContain("http://operator:3001/payments");
            expect(line).toContain("\\n    at ");
            expect(error.message).toBe(message);
            expect(error.stack).toBe(stack);
        });
    });

    test("replaces only the secret part", async () => {
        const { entry } = await written(() => logger.error(inMessage()));

        expect(entry.message).toBe(
            [
                "connect failed",
                "http://operator:3001/payments",
                "postgres://[redacted]@db:5432/store_test",
                "http://api:3000/webhooks?access_token=[redacted]&attempt=2",
                "password=[redacted]",
                "Bearer [redacted]",
            ].join(" "),
        );
    });

    test.each([
        ["a user without a password", "http://test-only@operator:3001"],
        ["a password with an @", "postgres://app:test@only@db/store_test"],
        ["a quoted value", 'client_secret="test-only with spaces"'],
        ["a value after another assignment", 'url="http://api?token=test-only"'],
        ["a lower case bearer token", "authorization: bearer test-only"],
        ["a bearer token after an assignment", "Authorization=Bearer test-only"],
    ])("redacts %s", async (_case, message) => {
        const { line } = await written(() => logger.error(new Error(message)));

        expect(line).not.toMatch(/test[-@]only/);
        expect(line).toContain("[redacted]");
    });

    // An outside caller controls some logged text. The time is measured because no timeout can stop
    // a regular expression: at this length a linear pattern takes milliseconds, a quadratic one seconds.
    test.each(["a", "-a", "=a", "://", " a=", 'password="', "token", "bearer ", " "])(
        "takes linear time on repeated %j",
        async (part) => {
            const long = part.repeat(Math.ceil(100_000 / part.length));
            const start = performance.now();

            await written(() => logger.info(long));

            expect(performance.now() - start).toBeLessThan(1000);
        },
    );
});

const child = logger.child({ buyer_id: "buyer-1" });
// Every way an Error reaches the logger. winston hands each one to the format in another shape.
const errorCalls: [string, (value: object) => void][] = [
    ["logger.error(err)", (value) => logger.error(value)],
    ["logger.error('x', { error: err })", (value) => logger.error("x", { error: value })],
    ["logger.error('x', err)", (value) => logger.error("x", value)],
    ["the cause of another Error", (cause) => logger.error(new Error("outer", { cause }))],
    ["child.error(err)", (value) => child.error(value)],
    ["child.error('x', err)", (value) => child.error("x", value)],
];

describe("logger redaction of a toJSON of the caller", () => {
    // "detail" is not a sensitive name, so it stays out of the line only if toJSON is never called.
    const secrets = () => ({
        password: "test-only-pw",
        authorization: "test-only-auth",
        detail: "test-only-detail",
    });

    class FieldError extends Error {
        toJSON = () => ({ ...this, ...secrets() });
    }

    describe.each([
        ["assigned", () => Object.assign(new Error("request failed"), { toJSON: secrets })],
        ["a class field", () => new FieldError("request failed")],
    ])("on an Error, %s", (_how, make) => {
        test.each(errorCalls)("keeps the message and stack for %s", async (_case, log) => {
            const error = make();

            const { line } = await written(() => log(error));

            expect(line).toContain("request failed");
            expect(line).toContain("\\n    at ");
            expect(line).not.toContain("test-only");
            expect(error.toJSON()).toMatchObject(secrets());
        });
    });

    test.each(errorCalls)("writes none of a plain object for %s", async (_case, log) => {
        const value = {
            order_id: "order-1",
            toJSON: () => ({ password: "test-only-pw", authorization: "test-only-auth" }),
        };

        const { line } = await written(() => log(value));

        expect(line).not.toContain("test-only");
    });
});

describe("logger redaction of the other strings of an Error", () => {
    const invalidUrlError = () => {
        try {
            new URL("postgres://app:test-only-url@[bad");
        } catch (error) {
            return error as Error;
        }
        throw new Error("the URL parsed");
    };

    test.each(errorCalls)("redacts the input of an invalid URL for %s", async (_case, log) => {
        const error = invalidUrlError();

        const { line } = await written(() => log(error));

        expect(line).toContain("Invalid URL");
        expect(line).toContain("ERR_INVALID_URL");
        expect(line).not.toContain("test-only");
        expect(error).toHaveProperty("input", "postgres://app:test-only-url@[bad");
    });

    describe.each([
        ["a string cause", () => "connect failed password=test-only-cause"],
        ["an object cause", () => ({ detail: "Bearer test-only-bearer" })],
        ["a URL cause", () => new URL("postgres://app:test-only-url@db:5432/store_test")],
    ])("with %s", (_what, makeCause) => {
        test.each(errorCalls)("writes no secret for %s", async (_case, log) => {
            const cause = makeCause();
            const error = new Error("request failed", { cause });

            const { line } = await written(() => log(error));

            expect(line).toContain("request failed");
            expect(line).not.toContain("test-only");
            if (typeof cause === "string") expect(line).toContain("connect failed");
            expect(error.cause).toBe(cause);
            expect(cause).toEqual(makeCause());
        });
    });

    test.each(errorCalls)("redacts the errors of an AggregateError for %s", async (_case, log) => {
        const errors = () => ["password=test-only-entry", { detail: "Bearer test-only-item" }];
        const error = new AggregateError(errors(), "all refused");

        const { line } = await written(() => log(error));

        expect(line).toContain("all refused");
        expect(line).not.toContain("test-only");
        expect(error.errors).toEqual(errors());
    });

    test.each(errorCalls.filter(([name]) => name.includes("'x', err")))(
        "writes the errors of an AggregateError for %s",
        async (_case, log) => {
            const refused = new Error("connect refused");

            const { entry } = await written(() => log(new AggregateError([refused], "all refused")));

            expect(entry.errors).toEqual([{ message: "connect refused", stack: refused.stack }]);
        },
    );

    test("keeps a url without credentials in a field of an Error", async () => {
        const error = Object.assign(new Error("failed"), { input: "http://operator:3001/payments" });

        const { entry } = await written(() => logger.error("x", { error }));

        expect(entry.error).toMatchObject({ input: "http://operator:3001/payments" });
    });
});
