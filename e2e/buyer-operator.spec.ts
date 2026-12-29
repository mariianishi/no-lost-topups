import { expect, test, type Page } from "@playwright/test";
import { OPERATOR, resetOperator, storeRows, type Topup } from "./support.js";

// The mock operator panel of the page of the Compose stack. The top-ups and ledger entries stay in
// the demo database.

// A reset restores "deliver" with a delay of 5 s.
test.beforeEach(async ({ request }) => {
    await resetOperator(request);
});

test.afterEach(async ({ request }) => {
    await resetOperator(request);
});

function panelOf(page: Page) {
    const panel = page.getByRole("region", { name: "Mock operator" });
    const choice = (name: string) => panel.getByRole("radio", { name: new RegExp(`^${name}`) });
    return {
        panel,
        delivered: choice("Webhook delivered"),
        delayed: choice("Webhook delayed"),
        dropped: choice("Webhook dropped"),
        failed: choice("Payment failed"),
        delay: panel.getByLabel("Delay, seconds (delayed only)"),
    };
}

/** Adds the $50.00 that the field starts with, and returns the top-up. */
async function addMoney(page: Page): Promise<Topup> {
    const answered = page.waitForResponse("**/api/topups");
    await page.getByRole("region", { name: "Add money" }).getByRole("button").click();
    return (await (await answered).json()) as Topup;
}

const firstRowOf = (page: Page) => page.getByRole("region", { name: "History" }).getByRole("listitem").first();

test("under Payment failed a top-up is failed", async ({ page }) => {
    await page.goto("/");
    const { delivered, failed, delay } = panelOf(page);
    await expect(delivered).toBeChecked();
    await expect(delay).toHaveValue("5");

    await failed.click();
    await expect(failed).toBeChecked();
    await addMoney(page);

    for (const text of ["$50.00", "failed", "operator_declined", "none"]) {
        await expect(firstRowOf(page)).toContainText(text);
    }
});

test("under Webhook delayed a top-up is confirmed after the delay, and the choice stays", async ({ page, request }) => {
    await page.goto("/");
    const { panel, delivered, delayed, delay } = panelOf(page);
    await expect(delivered).toBeChecked();
    await delayed.click();
    await expect(delayed).toBeChecked();
    await delay.fill("8");
    await delay.press("Enter");
    await expect
        .poll(async (): Promise<unknown> => (await request.get(`${OPERATOR}/scenario`)).json())
        .toEqual({ scenario: "delay", delay_seconds: 8 });
    // A reload would lose this.
    await page.evaluate(() => (document.body.dataset.loaded = "once"));

    const topup = await addMoney(page);
    const row = firstRowOf(page);
    await expect(row).toContainText("pending");

    await expect(row).toContainText("confirmed", { timeout: 20_000 });
    await expect(row).toContainText("+$50.00");
    await expect(row).not.toContainText("Recovered");
    await expect(page.locator("body")).toHaveAttribute("data-loaded", "once");
    const entries = await storeRows(/* sql */ `
        select entry.source, entry.created_at - topup.created_at >= interval '8 seconds' as after_delay
        from ledger_entry as entry join topup on topup.id = entry.topup_id
        where topup.id = '${topup.id}'
    `);
    expect(entries).toEqual([{ source: "webhook", after_delay: true }]);

    await page.reload();

    await expect(delayed).toBeChecked();
    await expect(delay).toHaveValue("8");

    await panel.getByRole("button", { name: "Hide" }).click();

    await expect(panel.getByRole("radio")).toHaveCount(0);
    await expect(delay).toHaveCount(0);

    await panel.getByRole("button", { name: "Show" }).click();

    await expect(delayed).toBeChecked();
});

test("a wrong delay sends nothing, and a change that fails keeps the old choice", async ({ page }) => {
    const sent: unknown[] = [];
    page.on("request", (request) => {
        if (request.method() === "PUT") sent.push(request.postDataJSON());
    });
    await page.goto("/");
    const { panel, delivered, dropped, delay } = panelOf(page);
    await expect(delivered).toBeChecked();
    await expect(delay).toHaveValue("5");
    const alert = panel.getByRole("alert");

    for (const typed of ["-1", "1.5", "", "3601"]) {
        await delay.fill(typed);
        await expect(alert).toHaveCount(0);

        await delay.press("Enter");

        await expect(alert).toHaveText("Enter a delay from 0 to 3600 whole seconds");
    }
    await delay.blur();
    // The panel reads the operator meanwhile, and leaves what is typed.
    await page.waitForResponse("**/operator/scenario");
    await page.waitForResponse("**/operator/scenario");
    await expect(delay).toHaveValue("3601");
    expect(sent).toEqual([]);

    await page.route("**/operator/scenario", (route) =>
        route.request().method() === "PUT" ? route.fulfill({ status: 500 }) : route.continue(),
    );
    await dropped.click();

    const notChanged = alert.filter({ hasText: "mock operator" });
    await expect(notChanged).toHaveText("Cannot reach the mock operator. Choose again.");
    await expect(delivered).toBeChecked();
    await expect(dropped).not.toBeChecked();
    expect(sent).toEqual([{ scenario: "drop", delay_seconds: 5 }]);
});
