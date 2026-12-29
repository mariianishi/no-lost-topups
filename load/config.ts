// The sizes of the load scenarios, and their targets, which are the ones of "Load targets" in
// docs/decisions/testing-and-delivery.md.
const config = {
    /** How many top-ups, each with its ledger entry, every scenario is measured with at least. */
    seed: { topups: 100_000, amountCents: 1, concurrency: 25 },
    webhooks: {
        quiet: { count: 10, intervalMs: 1_000 },
        burst: { count: 2_000, intervalMs: 5 },
        p95: { atMost: 200 },
        drainMs: { atMost: 5_000 },
    },
    pay: { orders: 50, balanceCents: 10_000, paid: 3, rejected: 47, leftCents: 1_000, p95: { under: 300 } },
    reconciliation: {
        pending: 100,
        runMs: { under: 5_000 },
        /** The p95 of a payment during the run stays under this many times the idle one, or under duringMs. */
        duringFactor: 2,
        duringMs: { under: 20 },
        idleSamples: 100,
        /** Topped up before the run, so every payment of its samples is paid. */
        fundsCents: 10_000_000,
        index: "topup_status_idx",
    },
    history: { pages: 100, p95: { under: 100 } },
    /** The item of every order of the load check, which costs 3000 cents. */
    itemId: "phone-case",
    // The placeholder that Compose falls back to, and that .env.example holds.
    webhookSecret: "local-only-webhook-secret",
    timeouts: {
        requestMs: 30_000,
        queryMs: 60_000,
        /** A run that asks about every payment of the operator, as the first one does. */
        runMs: 5 * 60_000,
        /** For the store to credit what it was told, and for the backlog to drain. */
        settleMs: 3 * 60_000,
        /** How long an idle connection of Postgres may keep its statistics to itself, and more. */
        statisticsMs: 11_000,
        commandMs: 30 * 60_000,
    },
} as const;

export default config;
