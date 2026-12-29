import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { effectScope } from "vue";
import type { Answer } from "../api";
import { useServerValue } from "../server-value";

beforeEach(() => {
    vi.useFakeTimers();
});

afterEach(() => {
    scope.stop();
    vi.useRealTimers();
});

let scope = effectScope();

/** Requests that the test answers one by one. */
function held() {
    const waiting: ((answer: Answer | undefined) => void)[] = [];
    const send = vi.fn(() => new Promise<Answer | undefined>((resolve) => waiting.push(resolve)));
    const answer = async (value?: string, index = 0) => {
        waiting.splice(index, 1)[0]!(value === undefined ? undefined : { status: 200, body: value });
        await vi.advanceTimersByTimeAsync(0);
    };
    return { send, answer };
}

function start() {
    const read = held();
    scope = effectScope();
    const value = scope.run(() => useServerValue<string>(read.send, 2_000))!;
    return { read, value };
}

describe("a value of the server", () => {
    test("is read again and again, and a failed read keeps what is shown", async () => {
        const { read, value } = start();

        await read.answer("first");
        expect(value.shown.value).toBe("first");
        await vi.advanceTimersByTimeAsync(2_000);
        await read.answer();

        expect(value.shown.value).toBe("first");
        expect(value.failed.value).toBe(true);
    });

    test("is not replaced by a read that started before a change was answered", async () => {
        const { read, value } = start();
        await read.answer("old");
        await vi.advanceTimersByTimeAsync(2_000);
        const write = held();

        const changed = value.change(write.send);
        await vi.advanceTimersByTimeAsync(0);
        await write.answer("new");
        await read.answer("old");

        expect(await changed).toBe(true);
        expect(value.shown.value).toBe("new");
        // And it is read again at once.
        expect(read.send).toHaveBeenCalledTimes(3);
    });

    test("is changed one request after the other, and shows the answer of the last", async () => {
        const { read, value } = start();
        await read.answer("old");
        const write = held();

        void value.change(write.send);
        void value.change(write.send);
        await vi.advanceTimersByTimeAsync(0);
        expect(write.send).toHaveBeenCalledTimes(1);
        await write.answer("first");

        expect(value.shown.value).toBe("old");
        expect(write.send).toHaveBeenCalledTimes(2);
        await write.answer("second");
        expect(value.shown.value).toBe("second");
    });

    test("keeps the old one when a change fails", async () => {
        const { read, value } = start();
        await read.answer("old");
        const write = held();

        const changed = value.change(write.send);
        await vi.advanceTimersByTimeAsync(0);
        await write.answer();

        expect(await changed).toBe(false);
        expect(value.shown.value).toBe("old");
    });
});
