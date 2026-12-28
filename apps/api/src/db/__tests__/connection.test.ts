import postgres from "postgres";
import { afterEach, expect, test, vi } from "vitest";
import { openDatabase } from "../connection.js";

// A fake driver: nothing here connects anywhere.
vi.mock("postgres", () => ({
    default: vi.fn(() => Object.assign(() => Promise.resolve([]), { end: () => Promise.resolve() })),
}));

afterEach(() => {
    vi.unstubAllEnvs();
});

test.each([
    ["postgres://app:test-only@127.0.0.1/store_test", 5432],
    ["postgres://app:test-only@127.0.0.1:5434/store_test", 5434],
])("the port comes from %s, and never from PGPORT", async (url, port) => {
    vi.stubEnv("PGPORT", "1");

    (await openDatabase(url))._unsafeUnwrap();

    expect(postgres).toHaveBeenLastCalledWith(url, expect.objectContaining({ port }));
});
