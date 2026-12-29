// For tests only. The build leaves this directory out.
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { json } from "node:stream/consumers";
import { eventOf } from "../webhooks/test-support/webhook-fixtures.js";

/** An operator of a test's own, on a free port, never the one of the stack. */
export async function startFakeOperator(): Promise<FakeOperator> {
    const payments = new Map<string, Payment>();
    let answering = Promise.resolve();

    const record = (topup: { id: string; amount_cents: number }): Payment => {
        const { payment } = eventOf(topup);
        payments.set(topup.id, payment);
        return payment;
    };
    const reply = (response: ServerResponse, status: number, body: unknown) => {
        response.writeHead(status, { "content-type": "application/json" });
        response.end(JSON.stringify(body));
    };
    const answer = async (reference: string | null, response: ServerResponse) => {
        await answering;
        const found = [...payments.values()].filter((payment) => reference === null || payment.reference === reference);
        reply(response, 200, { payments: found, next_cursor: null });
    };
    const create = async (request: IncomingMessage, response: ServerResponse) => {
        const order = (await json(request)) as { reference: string; amount_cents: number };
        await answering;
        reply(response, 201, record({ id: order.reference, amount_cents: order.amount_cents }));
    };
    const server = createServer((request, response) => {
        const reference = new URL(request.url!, "http://operator").searchParams.get("reference");
        void (request.method === "POST" ? create(request, response) : answer(reference, response));
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));

    return {
        url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
        pay: record,
        hold: () => {
            const released = Promise.withResolvers<void>();
            answering = released.promise;
            return released.resolve;
        },
        forget: () => {
            payments.clear();
        },
        close: async () => {
            server.closeAllConnections();
            await new Promise((resolve) => server.close(resolve));
        },
    };
}

////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Types
////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

export interface FakeOperator {
    url: string;
    /** Records that the payment of the top-up succeeded as requested. */
    pay: (topup: { id: string; amount_cents: number }) => void;
    /** Keeps every answer waiting, until the returned function is called. */
    hold: () => () => void;
    /** Removes every payment. */
    forget: () => void;
    close: () => Promise<void>;
}

type Payment = ReturnType<typeof eventOf>["payment"];
