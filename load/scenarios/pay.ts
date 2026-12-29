// Many payments at once by the one buyer, on a balance that covers only some of them.
import { randomUUID } from "node:crypto";
import { API, balance, makeBalance, setScenario, type Order } from "../../e2e/support.js";
import config from "../config.js";
import { formatLimit, p95Reading } from "../report.js";
import { json, send, type Answer, type Tally } from "../requests.js";
import type { Scenario } from "../scenario.js";

const { orders, balanceCents, paid, rejected, leftCents, p95 } = config.pay;

const dollars = (cents: number) => `$${(cents / 100).toFixed(2)}`;

const TARGETS = {
    split: { label: "paid and rejected", target: `${paid} paid, ${rejected} rejected` },
    balance: { label: "balance after", target: dollars(leftCents) },
    p95: { label: "payment", target: `p95 ${formatLimit(p95)}` },
};

/** A new order of the item of the load check. */
export const sendOrder = (tally: Tally): Promise<Answer> =>
    send(tally, `${API}/orders`, json("POST", { catalog_item_id: config.itemId, idempotency_key: randomUUID() }));

/** The status of the order of a 201 answer, and nothing of another answer. */
export function orderStatus({ status, body }: Answer): string | undefined {
    return status === 201 ? (JSON.parse(body) as Order).status : undefined;
}

export const pay: Scenario = {
    title: `payments: ${orders} at once on a balance of ${dollars(balanceCents)}`,
    targets: Object.values(TARGETS),
    measure: async ({ request, tally, record, noteCounts }) => {
        // The operator has to deliver the webhook of the top-up that completes the balance.
        await setScenario(request, "deliver");
        await makeBalance(request, balanceCents);
        await noteCounts();

        const answers = await Promise.all(Array.from({ length: orders }, () => sendOrder(tally)));

        const statuses = answers.map(orderStatus);
        const paidCount = statuses.filter((status) => status === "paid").length;
        const rejectedCount = statuses.filter((status) => status === "rejected").length;
        record(TARGETS.split, {
            measured: `${paidCount} paid, ${rejectedCount} rejected, of ${orders}`,
            met: paidCount === paid && rejectedCount === rejected,
        });
        const left = await balance();
        record(TARGETS.balance, { measured: dollars(left), met: left === leftCents });
        record(
            TARGETS.p95,
            p95Reading(
                answers.map(({ ms }) => ms),
                p95,
            ),
        );
    },
};
