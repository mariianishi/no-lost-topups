import { Hono } from "hono";
import { getCatalog, type CatalogOptions } from "./get-catalog.js";

export type { CatalogOptions } from "./get-catalog.js";

export function catalogRoutes(options: CatalogOptions): Hono {
    const app = new Hono();

    app.route("/", getCatalog(options));

    return app;
}
