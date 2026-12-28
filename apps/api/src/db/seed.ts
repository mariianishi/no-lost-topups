import type { Transaction } from "./connection.js";

export const DEMO_BUYER_ID = 1;

export const CATALOG = [
    { id: "headphones", name: "Headphones", price_cents: 8000 },
    { id: "keyboard", name: "Keyboard", price_cents: 8000 },
    { id: "phone-case", name: "Phone case", price_cents: 3000 },
];

/** Inserts the seed rows that are missing, and leaves existing rows as they are. */
export async function insertSeedRows(tx: Transaction): Promise<void> {
    await tx /* sql */ `insert into buyer (id) values (${DEMO_BUYER_ID}) on conflict do nothing`;
    await tx /* sql */ `insert into catalog_item ${tx(CATALOG)} on conflict do nothing`;
}
