// For tests only. The build leaves this directory out.
import { createServer, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { eventOf } from "../webhooks/test-support/webhook-fixtures.js";

/** An operator of a test's own, on a free port, never the one of the stack. */
export async function startFakeOperator(): Promise<FakeOperator> {
    const payments = new Map<string, Payment>();
    let answering = Promise.resolve();

    const answer = async (reference: string | null, response: ServerResponse) => {
        await answering;
        const found = [...payments.values()].filter((payment) => reference === null || payment.reference === reference);
        response.writeHead(200, { "content-type": "application/json" });
        response.end(JSON.stringify({ payments: found, next_cursor: null }));
    };
    const server = createServer((request, response) => {
        void answer(new URL(request.url!, "http://operator").searchParams.get("reference"), response);
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));

    return {
        url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
        pay: (topup) => {
            payments.set(topup.id, eventOf(topup).payment);
        },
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
