import { describe, expect, test } from "vitest";
import type { Answer } from "../api";
import { readPages } from "../history";

const page = (balance_cents: number, id: string, next_cursor: string | null) => ({
    status: 200,
    body: { balance_cents, operations: [{ id }], next_cursor },
});

/** A store with three pages of one operation each. */
const store =
    (answers: Record<string, Answer>, asked: string[] = []) =>
    (path: string) => {
        asked.push(path);
        return Promise.resolve(answers[path]);
    };

const PAGES = {
    "/history": page(300, "c", "after-c"),
    "/history?cursor=after-c": page(200, "b", "after-b"),
    "/history?cursor=after-b": page(100, "a", null),
};

describe("the shown pages of the history", () => {
    test("are read one after the other along the cursor, with the balance of the first", async () => {
        const asked: string[] = [];

        expect(await readPages(2, store(PAGES, asked))).toEqual({
            balanceCents: 300,
            operations: [{ id: "c" }, { id: "b" }],
            pages: 2,
            hasMore: true,
        });
        expect(asked).toEqual(["/history", "/history?cursor=after-c"]);
    });

    test("end at the last page", async () => {
        expect(await readPages(5, store(PAGES))).toMatchObject({ pages: 3, hasMore: false });
    });

    test.each([undefined, { status: 500 }])("are not read in part, after %j for a page", async (answer) => {
        const answers = { "/history": PAGES["/history"], ...(answer && { "/history?cursor=after-c": answer }) };

        expect(await readPages(2, store(answers))).toBeUndefined();
    });
});
