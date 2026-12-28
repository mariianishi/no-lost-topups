import { inspect } from "node:util";
import { expect, test } from "vitest";
import type { Transaction } from "../connection.js";
import { createRole } from "../roles.js";

const PASSWORD = "test-only-role-password";

test("a failure to set a password repeats neither the statement nor the password", async () => {
    const statement = `alter role store_app password '${PASSWORD}'`;
    // As postgres.js fails: the statement is a property of the error.
    const failure = Object.assign(new Error("permission denied"), { query: statement });
    // A stand-in for a transaction, so no database is needed to make the statement fail.
    const tx = Object.assign(
        (first: string | TemplateStringsArray) => {
            if (typeof first === "string") return first;
            return Promise.resolve(first.join("").includes("format(") ? [{ statement }] : []);
        },
        { unsafe: () => Promise.reject(failure) },
    ) as unknown as Transaction;

    const error = await createRole(tx, "store_app", PASSWORD).catch((cause: unknown) => cause);

    // With the stack, the cause and every other field.
    const written = inspect(error);
    expect(written).toContain("Cannot set the password of the role store_app: permission denied");
    expect(written).not.toContain(PASSWORD);
});
