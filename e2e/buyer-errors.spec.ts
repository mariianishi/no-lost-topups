import { expect, test, type Page, type Route } from "@playwright/test";
import { resetOperator, setScenario, storeRows } from "./support.js";

// The page of the Compose stack, when the store or the operator does not answer as it should. The
// orders, top-ups and ledger entries stay in the demo database.

test.beforeEach(async ({ request }) => {
    await setScenario(request, "deliver");
});

test.afterEach(async ({ request }) => {
    await resetOperator(request);
});

/**
 * Records the idempotency key of each request to the path, and lets the first one end as `first`
 * does it. The later ones reach the store.
 */
async function keysSent(page: Page, path: string, first: (route: Route) => Promise<void>): Promise<string[]> {
    const keys: string[] = [];
    await page.route(`**/api${path}`, async (route) => {
        keys.push((route.request().postDataJSON() as { idempotency_key: string }).idempotency_key);
        if (keys.length === 1) await first(route);
        else await route.continue();
    });
    return keys;
}

/** Lets the store get the request, and cuts its answer. */
async function cutAnswer(route: Route): Promise<void> {
    await route.fetch();
    await route.abort("connectionreset");
}

const rowsWithKey = (table: "topup" | "order", key: string) =>
    storeRows(/* sql */ `select id from "${table}" where idempotency_key = '${key}'`);

test("after a 503 the next Add money sends the same key, and after success a new one", async ({ page }) => {
    const keys = await keysSent(page, "/topups", (route) =>
        route.fulfill({ status: 503, json: { error: "operator_unavailable" } }),
    );
    await page.goto("/");
    const section = page.getByRole("region", { name: "Add money" });
    const addMoney = section.getByRole("button");

    await addMoney.click();

    await expect(section.getByRole("alert")).toHaveText(
        "The payment operator did not answer. Press Add money to try again.",
    );
    await expect(addMoney).toBeEnabled();

    await addMoney.click();

    await expect(section.getByRole("status", { name: "Latest top-up" })).toContainText("$50.00");
    await expect(addMoney).toBeEnabled();
    await expect(section.getByRole("alert")).toHaveCount(0);
    expect(keys).toHaveLength(2);
    expect(keys[1]).toBe(keys[0]);

    const answered = page.waitForResponse("**/api/topups");
    await addMoney.click();
    await answered;

    expect(keys).toHaveLength(3);
    expect(keys[2]).not.toBe(keys[0]);
});

test("an order whose answer is lost is sent again after a reload, and is one order", async ({ page }) => {
    const keys = await keysSent(page, "/orders", cutAnswer);
    await page.goto("/");
    const shop = page.getByRole("region", { name: "Shop" });
    const pay = shop.getByRole("button", { name: /^(Pay|Paying\.\.\.)$/ });
    const phoneCase = shop.getByRole("button", { name: "Phone case" });
    await phoneCase.click();

    await pay.click();

    await expect(shop.getByRole("alert")).toHaveText("No answer from the store. Press Pay to try again.");
    await expect(pay).toBeEnabled();
    await expect(phoneCase).toBeEnabled();
    expect(keys).toHaveLength(1);

    await page.reload();

    await expect(shop.getByRole("status", { name: "Payment result" })).toContainText(/paid|rejected/);
    await expect(phoneCase).toHaveAttribute("aria-pressed", "true");
    expect(keys).toHaveLength(2);
    expect(keys[1]).toBe(keys[0]);
    expect(await rowsWithKey("order", keys[0]!)).toHaveLength(1);
});

test("an unanswered Add money is sent again after a reload, and is one top-up", async ({ page }) => {
    const keys = await keysSent(page, "/topups", cutAnswer);
    await page.goto("/");
    const section = page.getByRole("region", { name: "Add money" });
    await page.getByLabel("Amount, USD").fill("12.34");

    await section.getByRole("button").click();

    await expect(section.getByRole("alert")).toHaveText("No answer from the store. Press Add money to try again.");
    expect(keys).toHaveLength(1);

    const answered = page.waitForResponse("**/api/topups");
    await page.reload();

    expect((await answered).status()).toBe(200);
    await expect(page.getByLabel("Amount, USD")).toHaveValue("12.34");
    await expect(section.getByRole("button")).toBeEnabled();
    expect(keys).toHaveLength(2);
    expect(keys[1]).toBe(keys[0]);
    expect(await rowsWithKey("topup", keys[0]!)).toHaveLength(1);
});

test("an amount that the store would not take sends nothing", async ({ page }) => {
    const sent: unknown[] = [];
    page.on("request", (request) => {
        if (request.method() === "POST") sent.push(request.postDataJSON());
    });
    await page.goto("/");
    const section = page.getByRole("region", { name: "Add money" });
    const field = page.getByLabel("Amount, USD");

    for (const [typed, message] of [
        ["", "Enter an amount greater than $0.00"],
        ["0", "Enter an amount greater than $0.00"],
        ["12.345", "Enter an amount like 50.00, up to $21474836.47"],
    ] as const) {
        await field.fill(typed);
        await expect(section.getByRole("alert")).toHaveCount(0);

        await section.getByRole("button").click();

        await expect(section.getByRole("alert")).toHaveText(message);
    }

    expect(sent).toEqual([]);
});

test("the page says that it cannot load the shop and the history, and tries again", async ({ page }) => {
    let storeIsUp = false;
    await page.route(/\/api\/(catalog|history)/, (route) =>
        storeIsUp ? route.continue() : route.fulfill({ status: 500, json: { error: "internal_error" } }),
    );

    await page.goto("/");

    const shop = page.getByRole("region", { name: "Shop" });
    const history = page.getByRole("region", { name: "History" });
    await expect(shop.getByRole("alert")).toHaveText("Cannot load the shop. Trying again.");
    await expect(history.getByRole("alert")).toHaveText("Cannot load the history. Trying again.");
    await expect(page.getByRole("status", { name: "Available balance" })).toHaveText("-");
    await expect(shop.getByRole("button", { name: "Pay" })).toBeDisabled();

    storeIsUp = true;

    await expect(shop.getByRole("button", { name: "Headphones" })).toBeVisible();
    await expect(page.getByRole("status", { name: "Available balance" })).toHaveText(/^\$\d+\.\d\d$/);
    await expect(page.getByRole("alert")).toHaveCount(0);
});
