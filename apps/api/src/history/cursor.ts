// The cursor of GET /history: the position of the last operation of a page, in base64url. Clients
// only send it back.
import { err, ok, type Result } from "neverthrow";
import type { Position } from "../db/history.js";

// The second of the time, its six digits, and the id. Postgres has no year 0.
const TEXT =
    /^([1-9]\d{3}-\d\d-\d\dT\d\d:\d\d:\d\d)(\.\d{6}Z)_([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;

/** Whether the text is a time that exists. A date takes 30 February as a day of March. */
function exists(second: string): boolean {
    const date = new Date(`${second}Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(second);
}

export function writeCursor({ createdAt, id }: Position): string {
    return Buffer.from(`${createdAt}_${id}`).toString("base64url");
}

/** The position that the cursor holds, checked so that the database takes it. */
export function readCursor(cursor: string): Result<Position, Error> {
    const [, second, fraction, id] = TEXT.exec(Buffer.from(cursor, "base64url").toString()) ?? [];
    return second && fraction && id && exists(second)
        ? ok({ createdAt: second + fraction, id })
        : err(new Error("Not a cursor of the history"));
}
