import { describe, expect, test } from "vitest";
import type { Answer } from "../api";
import { attemptsIn, type AttemptStorage } from "../attempts";

function memory(): AttemptStorage {
    const items = new Map<string, string>();
    return {
        getItem: (name) => items.get(name) ?? null,
        setItem: (name, value) => void items.set(name, value),
        removeItem: (name) => void items.delete(name),
    };
}

/** Sends the value, gets this answer, and returns the key that the request carried. */
async function send(storage: AttemptStorage, value: string, status?: number): Promise<string> {
    let sent = "";
    await attemptsIn(storage, "pay").send(value, (key) => {
        sent = key;
        return Promise.resolve<Answer | undefined>(status === undefined ? undefined : { status });
    });
    return sent;
}

const saved = (storage: AttemptStorage) => attemptsIn(storage, "pay").saved();

describe("an attempt", () => {
    test("is saved with its key before the request is sent", async () => {
        const storage = memory();

        await attemptsIn(storage, "pay").send("phone-case", (key) => {
            expect(saved(storage)).toEqual({ key, value: "phone-case" });
            return Promise.resolve(undefined);
        });
    });

    test.each([undefined, 500, 502, 503])("keeps its key after the answer %s", async (status) => {
        const storage = memory();

        const first = await send(storage, "phone-case", status);
        expect(saved(storage)).toEqual({ key: first, value: "phone-case" });

        expect(await send(storage, "phone-case", status)).toBe(first);
    });

    test.each([200, 201, 400, 409])("is over after the answer %i", async (status) => {
        const storage = memory();

        const first = await send(storage, "phone-case", status);

        expect(saved(storage)).toBeUndefined();
        expect(await send(storage, "phone-case", status)).not.toBe(first);
    });

    test("of another value has a new key", async () => {
        const storage = memory();

        const first = await send(storage, "phone-case");
        const second = await send(storage, "headphones");

        expect(second).not.toBe(first);
        expect(saved(storage)).toEqual({ key: second, value: "headphones" });
    });

    test("is apart from one of another name", async () => {
        const storage = memory();
        await send(storage, "5000");

        expect(attemptsIn(storage, "add-money").saved()).toBeUndefined();
    });

    test.each(["not JSON", "null", `{"key":1,"value":"a"}`, `{"key":"a"}`])("saved as %s is none", (text) => {
        const storage = memory();
        storage.setItem("pay", text);

        expect(saved(storage)).toBeUndefined();
    });
});
