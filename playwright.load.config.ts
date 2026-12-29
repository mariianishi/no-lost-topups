import { defineConfig } from "@playwright/test";
import { API } from "./e2e/support.js";
import config from "./load/config.js";

// The load check, which playwright.config.ts leaves out. It drives the Docker Compose stack, needs a
// freshly reset demo database, and takes minutes.
export default defineConfig({
    testDir: "load",
    // Not the unit tests of load/, which Vitest runs.
    testMatch: "**/*.spec.ts",
    // It switches the periodic reconciliation of the stack off, as for the end-to-end tests, so a run
    // of it changes nothing while the scenarios are measured.
    globalSetup: "./e2e/global-setup.ts",
    globalTeardown: "./load/global-teardown.ts",
    workers: 1,
    timeout: config.timeouts.commandMs,
    reporter: [["list"], ["./load/reporter.ts"]],
    use: { baseURL: API },
});
