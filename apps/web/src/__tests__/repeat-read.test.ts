import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { repeatRead } from "../repeat-read";

beforeEach(() => {
    vi.useFakeTimers();
});

afterEach(() => {
    vi.useRealTimers();
});

/** A read that goes on until the test ends it. */
function heldRead() {
    const ends: (() => void)[] = [];
    const read = vi.fn(() => new Promise<void>((resolve) => ends.push(resolve)));
    const end = async () => {
        ends.shift()!();
        await vi.advanceTimersByTimeAsync(0);
    };
    return { read, end };
}

describe("a repeated read", () => {
    test("runs at once, and again 2 s after it ends", async () => {
        const { read, end } = heldRead();

        repeatRead(read, 2_000).refresh();
        expect(read).toHaveBeenCalledTimes(1);

        await vi.advanceTimersByTimeAsync(10_000);
        expect(read).toHaveBeenCalledTimes(1);

        await end();
        await vi.advanceTimersByTimeAsync(1_999);
        expect(read).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(1);
        expect(read).toHaveBeenCalledTimes(2);
    });

    test("asked for while one runs, runs once more when that one ends", async () => {
        const { read, end } = heldRead();
        const reader = repeatRead(read, 2_000);
        reader.refresh();

        reader.refresh();
        reader.refresh();
        expect(read).toHaveBeenCalledTimes(1);

        await end();
        expect(read).toHaveBeenCalledTimes(2);
        await end();
        expect(read).toHaveBeenCalledTimes(2);
    });

    test("asked for while waiting, runs at once and waits anew", async () => {
        const { read, end } = heldRead();
        const reader = repeatRead(read, 2_000);
        reader.refresh();
        await end();
        await vi.advanceTimersByTimeAsync(1_000);

        reader.refresh();
        expect(read).toHaveBeenCalledTimes(2);
        await end();
        await vi.advanceTimersByTimeAsync(1_999);

        expect(read).toHaveBeenCalledTimes(2);
    });
});
