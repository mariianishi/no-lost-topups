// The load check: it fills a freshly reset demo database through the running stack, runs the four
// scenarios of "Load targets" in docs/decisions/testing-and-delivery.md, and prints what it measured.
import { expect, test } from "@playwright/test";
import { writtenRows } from "./database.js";
import { buildReport, type ScenarioResult } from "./report.js";
import { REPORT_NAME } from "./reporter.js";
import { reasonOf, runScenario } from "./scenario.js";
import { history } from "./scenarios/history.js";
import { pay } from "./scenarios/pay.js";
import { reconciliation } from "./scenarios/reconciliation.js";
import { webhooks } from "./scenarios/webhooks.js";
import { seed } from "./seed.js";

test("the four load scenarios", async ({ request }, testInfo) => {
    // Before anything is written, so a database that was used stays as it is.
    if ((await writtenRows()) !== 0) {
        throw new Error("The demo database holds rows already. Run pnpm run db:reset, and then the load check again.");
    }

    const header: string[] = [];
    let blocked: string | undefined;
    try {
        header.push(await seed(request));
    } catch (error) {
        blocked = `seeding failed: ${reasonOf(error)}`;
    }

    const results: ScenarioResult[] = [];
    for (const scenario of [webhooks, pay, reconciliation, history]) {
        process.stdout.write(`measuring ${scenario.title}\n`);
        results.push(await runScenario(scenario, request, blocked));
    }

    const report = buildReport(header, results);
    // The reporter prints it, after everything that Playwright prints.
    await testInfo.attach(REPORT_NAME, { body: report.text, contentType: "text/plain" });
    expect(report.failures).toEqual([]);
});
