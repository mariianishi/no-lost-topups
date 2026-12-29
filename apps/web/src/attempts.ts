// An attempt to add money or to pay: one idempotency key for one value, saved before it is sent. It
// stays until the store says how it ended, so sending it again, also after a reload, never tops up
// or pays twice.
import type { Answer } from "./api";

/** The answers that end an attempt. After any other one, or none, its key is sent again. */
const FINAL = [200, 201, 400, 409];

function readAttempt(text: string | null): Attempt | undefined {
    try {
        const { key, value } = (JSON.parse(text ?? "") ?? {}) as Partial<Attempt>;
        return typeof key === "string" && typeof value === "string" ? { key, value } : undefined;
    } catch {
        return undefined;
    }
}

/** The attempts saved under the name, of which only the latest is kept. */
export function attemptsIn(storage: AttemptStorage, name: string) {
    const saved = () => readAttempt(storage.getItem(name));

    /** Sends the value with the key of the saved attempt, or with a new key for another value. */
    async function send(
        value: string,
        request: (key: string) => Promise<Answer | undefined>,
    ): Promise<Answer | undefined> {
        const last = saved();
        const key = last?.value === value ? last.key : crypto.randomUUID();
        storage.setItem(name, JSON.stringify({ key, value }));

        const answer = await request(key);
        if (answer && FINAL.includes(answer.status) && saved()?.key === key) storage.removeItem(name);
        return answer;
    }

    return { saved, send };
}

////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Types
////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

export type AttemptStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export interface Attempt {
    key: string;
    /** What is asked for: the cents of a top-up, or the id of the item. */
    value: string;
}
