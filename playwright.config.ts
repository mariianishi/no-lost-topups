import { defineConfig } from "@playwright/test";

// The tests drive the Docker Compose stack, which ./init.sh starts, so Playwright starts no server.
export default defineConfig({
    testDir: "e2e",
    // They switch the periodic reconciliation of the stack off for the tests, and on again after.
    globalSetup: "./e2e/global-setup.ts",
    globalTeardown: "./e2e/global-teardown.ts",
    // The stack is shared, and a test may reset the mock operator, which removes every payment. So no
    // two tests run at once.
    workers: 1,
    // Prints to the terminal only, so a failed run never waits on a report server.
    reporter: "list",
    use: { baseURL: "http://localhost:5173" },
    projects: [
        {
            name: "chromium",
            // The size of docs/design/laptop-dark.png at a scale of 2.
            use: { browserName: "chromium", viewport: { width: 1366, height: 768 } },
        },
    ],
});
