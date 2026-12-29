import { expect, test, type Page } from "@playwright/test";
import { OPERATOR, paymentsOf, resetOperator, setScenario, storeRows, type Topup } from "./support.js";

// The page of the Compose stack, as the buyer uses it. The top-ups and ledger entries stay in the
// demo database.

test.beforeEach(async ({ request }) => {
    await setScenario(request, "drop");
});

test.afterEach(async ({ request }) => {
    await resetOperator(request);
});

/** The balance in the header, in cents, once the page has read it. */
async function headerBalance(page: Page): Promise<number> {
    const balance = page.getByRole("status", { name: "Available balance" });
    await expect(balance).toHaveText(/^\$\d+\.\d\d$/);
    return Number((await balance.innerText()).replace(/[$.]/g, ""));
}

const money = (cents: number) => `$${(cents / 100).toFixed(2)}`;

test("a buyer adds money once, sees it pending, and then confirmed", async ({ page, request }) => {
    const sent: unknown[] = [];
    const released = Promise.withResolvers<void>();
    await page.route("**/api/topups", async (route) => {
        sent.push(route.request().postDataJSON());
        await released.promise;
        await route.continue();
    });
    await page.goto("/");
    const before = await headerBalance(page);
    const field = page.getByLabel("Amount, USD");
    const addMoney = page.getByRole("region", { name: "Add money" }).getByRole("button");
    const latest = page.getByRole("status", { name: "Latest top-up" });
    const firstRow = page.getByRole("region", { name: "History" }).getByRole("listitem").first();
    await expect(field).toHaveValue("50.00");

    await addMoney.dblclick();

    await expect(addMoney).toHaveText("Adding...");
    await expect(addMoney).toBeDisabled();
    await expect(page.getByRole("button", { name: "Pay" })).toBeEnabled();
    expect(sent).toEqual([expect.objectContaining({ amount_cents: 5000 })]);

    const answered = page.waitForResponse("**/api/topups");
    released.resolve();
    const topup = (await (await answered).json()) as Topup;

    await expect(addMoney).toHaveText("+ Add money");
    for (const shown of [firstRow, latest]) {
        await expect(shown).toContainText("$50.00");
        await expect(shown).toContainText("pending");
    }
    await expect(latest).toContainText("Waiting for the payment operator");
    await expect(firstRow).toContainText("none");
    expect(sent).toHaveLength(1);

    const [payment] = await paymentsOf(request, topup.id);
    expect((await request.post(`${OPERATOR}/test/payments/${payment!.id}/webhook`)).status()).toBe(202);

    await expect(firstRow).toContainText("confirmed", { timeout: 10_000 });
    await expect(firstRow).toContainText("+$50.00");
    await expect(latest).toContainText("confirmed");
    await expect(latest).toContainText("Added to your balance");
    await expect(page.getByRole("status", { name: "Available balance" })).toHaveText(money(before + 5000));
});

test("a slow double click on Add money adds one top-up", async ({ page }) => {
    const sent: unknown[] = [];
    page.on("request", (request) => {
        if (request.method() === "POST") sent.push(request.postDataJSON());
    });
    const topups = () => storeRows(/* sql */ `select id from topup where amount_cents = 1999`);
    const before = await topups();
    await page.goto("/");
    const addMoney = page.getByRole("region", { name: "Add money" }).getByRole("button");
    await page.getByLabel("Amount, USD").fill("19.99");

    // The first answer arrives between the two clicks.
    await addMoney.dblclick({ delay: 300 });

    await expect(page.getByRole("status", { name: "Latest top-up" })).toContainText("$19.99");
    await expect(addMoney).toBeEnabled();
    expect(sent).toEqual([expect.objectContaining({ amount_cents: 1999 })]);
    expect(await topups()).toHaveLength(before.length + 1);
});
