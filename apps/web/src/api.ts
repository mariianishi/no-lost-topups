// The one way the page talks to the store: /api on its own origin.
import config from "./config";

/**
 * A GET of the path, or a POST of the body as JSON. There is no answer on a network error, after
 * the timeout, or when a success cannot be read, so nobody knows then what the store did.
 */
export async function call(path: string, body?: unknown): Promise<Answer | undefined> {
    const post = body === undefined ? undefined : JSON.stringify(body);
    try {
        const response = await fetch(`${config.apiPath}${path}`, {
            method: post === undefined ? "GET" : "POST",
            ...(post !== undefined && { headers: { "content-type": "application/json" }, body: post }),
            signal: AbortSignal.timeout(config.requestTimeoutMs),
        });
        if (!response.ok) return { status: response.status };
        return { status: response.status, body: await response.json() };
    } catch {
        return undefined;
    }
}

////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Types
////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

export interface Answer {
    status: number;
    /** Only of a success. */
    body?: unknown;
}
