// The cursor of GET /reconciliation/runs: the id of the last run of a page, in base64url. Clients
// only send it back.
import { err, ok, type Result } from "neverthrow";

// Ids start at 1, and 18 digits always fit the column.
const ID = /^[1-9]\d{0,17}$/;

export function writeCursor(id: string): string {
    return Buffer.from(id).toString("base64url");
}

/** The id that the cursor holds. */
export function readCursor(cursor: string): Result<string, Error> {
    const id = Buffer.from(cursor, "base64url").toString();
    // Encoding it again refuses every text that only happens to decode to an id.
    return ID.test(id) && writeCursor(id) === cursor ? ok(id) : err(new Error("Not a cursor of the runs"));
}
