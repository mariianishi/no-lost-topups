// How the load check sends its requests with Node's fetch: timed, counted and never dropped.
import { createHmac } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { API, type Topup } from "../e2e/support.js";
import config from "./config.js";

const ATTEMPTS = 3;

export function createTally(): Tally {
    return { serverErrors: 0, unanswered: 0 };
}

/**
 * Sends the request, and reads the whole answer. The time runs from the send to the last byte. A
 * request with no answer is counted, has no status, and counts as one that took for ever.
 */
export async function send(
    tally: Tally,
    url: string,
    init: RequestInit = {},
    timeoutMs: number = config.timeouts.requestMs,
): Promise<Answer> {
    const startedAt = performance.now();
    try {
        const response = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
        const body = await response.text();
        const ms = performance.now() - startedAt;
        if (response.status >= 500) tally.serverErrors += 1;
        return { status: response.status, body, ms };
    } catch {
        tally.unanswered += 1;
        return { status: undefined, body: "", ms: Number.POSITIVE_INFINITY };
    }
}

export const json = (method: "POST" | "PUT", data: unknown): RequestInit => ({
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(data),
});

/** Does the work for each index below the count, at most `concurrency` at a time. */
export async function inParallel<T>(
    count: number,
    concurrency: number,
    work: (index: number) => Promise<T>,
): Promise<T[]> {
    const results: T[] = [];
    let next = 0;
    let failed = false;
    const worker = async () => {
        while (next < count && !failed) {
            const index = next;
            next += 1;
            try {
                results[index] = await work(index);
            } catch (error) {
                failed = true;
                throw error;
            }
        }
    };
    await Promise.all(Array.from({ length: concurrency }, worker));
    return results;
}

/** Starts the work for each item at its time, one interval after the other, and waits for no answer. */
export async function paced<T, R>(
    items: readonly T[],
    intervalMs: number,
    work: (item: T) => Promise<R>,
): Promise<{ results: Promise<R[]>; lastSentAt: number; firstSentAt: number }> {
    const firstSentAt = performance.now();
    let lastSentAt = firstSentAt;
    const started: Promise<R>[] = [];
    for (const [index, item] of items.entries()) {
        // From the start, so a late timer does not move the items after it.
        const wait = firstSentAt + index * intervalMs - performance.now();
        if (wait > 0) await sleep(wait);
        lastSentAt = performance.now();
        started.push(work(item));
    }
    return { results: Promise.all(started), firstSentAt, lastSentAt };
}

/**
 * A new top-up through the API. A request that failed in a way that may pass is sent again with the
 * same key, which makes no second top-up.
 */
export async function createTopup(tally: Tally, amountCents: number, key: string): Promise<Topup> {
    let answer: Answer | undefined;
    for (let attempt = 1; attempt <= ATTEMPTS; attempt += 1) {
        answer = await send(tally, `${API}/topups`, json("POST", { amount_cents: amountCents, idempotency_key: key }));
        if (answer.status === 201 || answer.status === 200) return JSON.parse(answer.body) as Topup;
        if (answer.status !== undefined && answer.status < 500) break;
    }
    throw new Error(`POST /topups answered ${answer?.status ?? "nothing"} for the key ${key}`);
}

/** The header Operator-Signature of a body that is sent now. */
export function signatureOf(body: string, now: Date = new Date()): string {
    const timestamp = Math.floor(now.getTime() / 1000);
    const signature = createHmac("sha256", config.webhookSecret).update(`${timestamp}.${body}`).digest("hex");
    return `t=${timestamp},v1=${signature}`;
}

////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Types
////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/** The answers that are a fault of the store or of the operator, and the requests with none. */
export interface Tally {
    serverErrors: number;
    unanswered: number;
}

export interface Answer {
    status: number | undefined;
    body: string;
    ms: number;
}
