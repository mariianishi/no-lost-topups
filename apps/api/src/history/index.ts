import { Hono } from "hono";
import { getHistory, type HistoryOptions } from "./get-history.js";

export type { HistoryOptions } from "./get-history.js";

export function historyRoutes(options: HistoryOptions): Hono {
    const app = new Hono();

    app.route("/", getHistory(options));

    return app;
}
