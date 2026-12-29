// The read of the items that the store sells.
import { ResultAsync } from "neverthrow";
import type { Database } from "./connection.js";
import { wrapError } from "./errors.js";

/** Every item of the catalog with its price, ordered by id. */
export function readCatalog(sql: Database): ResultAsync<CatalogItem[], Error> {
    const run = async () => {
        const items = await sql<CatalogItem[]> /* sql */ `
      select id, name, price_cents from catalog_item order by id
    `;
        return [...items];
    };
    return ResultAsync.fromPromise(run(), wrapError("Cannot read the catalog"));
}

////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Types
////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

export interface CatalogItem {
    id: string;
    name: string;
    price_cents: number;
}
