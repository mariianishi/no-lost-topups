// The one way the page talks to the store, under /api, and to the scenario of the mock operator, both
// on its own origin.
import config from "./config";

/** A GET of the path of the store, or a POST of the body as JSON. */
export function call(path: string, body?: unknown): Promise<Answer | undefined> {
    return request(`${config.apiPath}${path}`, body === undefined ? "GET" : "POST", body);
}

/** A PUT of the body as JSON to the path of the store. */
export function put(path: string, body: unknown): Promise<Answer | undefined> {
    return request(`${config.apiPath}${path}`, "PUT", body);
}

/** A GET of the scenario of the mock operator, or a PUT of another one. */
export function callScenario(setting?: unknown): Promise<Answer | undefined> {
    return request(config.operatorScenarioPath, setting === undefined ? "GET" : "PUT", setting);
}

/**
 * There is no answer on a network error, after the timeout, or when a success cannot be read, so
 * nobody knows then what the server did.
 */
async function request(url: string, method: string, body: unknown): Promise<Answer | undefined> {
    const json = body === undefined ? undefined : JSON.stringify(body);
    try {
        const response = await fetch(url, {
            method,
            ...(json !== undefined && { headers: { "content-type": "application/json" }, body: json }),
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
