import { Hono } from "hono";
import config from "../config.js";
import { listPaymentsQuery, validate } from "../schemas.js";
import type { OperatorState } from "../state.js";

export function listPayments({ payments }: OperatorState): Hono {
    const app = new Hono();

    app.get("/payments", (context) =>
        validate(listPaymentsQuery, context.req.query()).match(
            ({ reference, since, limit = config.defaultPageSize, cursor: after = 0 }) =>
                context.json(
                    payments.list({
                        limit,
                        after,
                        ...(reference !== undefined && { reference }),
                        ...(since && { since }),
                    }),
                ),
            (error) => context.json({ error }, 400),
        ),
    );

    return app;
}
