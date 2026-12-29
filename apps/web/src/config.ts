/** The settings of the page that are fixed in code. */
const config = {
    /** The store API, on the origin of the page. The web server forwards it, see vite.config.ts. */
    apiPath: "/api",
    /** The one path of the mock operator that the page reaches, forwarded in the same way. */
    operatorScenarioPath: "/operator/scenario",
    requestTimeoutMs: 10_000,
    /** How long after one read, or a failed read of the catalog, the next one starts. */
    pollIntervalMs: 2_000,
    /** The longest delay that the mock operator takes. */
    maxDelaySeconds: 3600,
    /** Where the unanswered attempts are saved in localStorage. */
    storage: {
        addMoney: "add-money-attempt",
        pay: "pay-attempt",
    },
    amount: {
        initial: "50.00",
        /** The most that the store takes for one top-up. */
        maxCents: 2_147_483_647,
    },
} as const;

export default config;
