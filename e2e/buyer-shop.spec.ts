import { expect, test } from "@playwright/test";
import { API, makeBalance, resetOperator, setScenario, storeRows } from "./support.js";

// The page of the Compose stack, as the buyer uses it. The orders, top-ups and ledger entries stay in
// the demo database.

test.beforeEach(async ({ request }) => {
    await setScenario(request, "deliver");
});

test.afterEach(async ({ request }) => {
    await resetOperator(request);
});

test("a buyer pays for an item, and is refused when the balance is too low", async ({ page, playwright }) => {
    const api = await playwright.request.newContext({ baseURL: API });
    await makeBalance(api, 10_000);
    await api.dispose();

    const released = Promise.withResolvers<void>();
    await page.route("**/api/orders", async (route) => {
        await released.promise;
        await route.continue();
    });
    await page.goto("/");
    const shop = page.getByRole("region", { name: "Shop" });
    const card = (name: string) => shop.getByRole("button", { name });
    const cards = ["Headphones", "Keyboard", "Phone case"].map(card);
    const pay = shop.getByRole("button", { name: /^(Pay|Paying\.\.\.)$/ });
    const result = shop.getByRole("status", { name: "Payment result" });
    const balance = page.getByRole("status", { name: "Available balance" });
    const firstRow = page.getByRole("region", { name: "History" }).getByRole("listitem").first();

    await expect(card("Headphones")).toContainText("$80.00");
    await expect(card("Keyboard")).toContainText("$80.00");
    await expect(card("Phone case")).toContainText("$30.00");
    await expect(card("Headphones")).toHaveAttribute("aria-pressed", "true");
    await expect(balance).toHaveText("$100.00");

    await pay.click();

    await expect(pay).toHaveText("Paying...");
    await expect(pay).toBeDisabled();
    for (const shown of cards) await expect(shown).toBeDisabled();
    await expect(page.getByRole("button", { name: "Add money" })).toBeEnabled();

    released.resolve();

    await expect(result).toContainText("paid");
    await expect(result).toContainText("Headphones bought");
    await expect(balance).toHaveText("$20.00");
    await expect(firstRow).toContainText("Order Headphones $80.00");
    await expect(firstRow).toContainText("-$80.00");
    await expect(pay).toHaveText("Pay");
    for (const shown of cards) await expect(shown).toBeEnabled();

    await pay.click();

    await expect(result).toContainText("rejected");
    await expect(result).toContainText("Insufficient funds. Nothing was debited.");
    await expect(balance).toHaveText("$20.00");
    await expect(firstRow).toContainText("insufficient funds");
    await expect(firstRow).toContainText("none");
});

test("a slow double click on Pay adds one order", async ({ page }) => {
    const sent: unknown[] = [];
    page.on("request", (request) => {
        if (request.method() === "POST") sent.push(request.postDataJSON());
    });
    const orders = () => storeRows(/* sql */ `select id from "order"`);
    const before = await orders();
    await page.goto("/");
    const shop = page.getByRole("region", { name: "Shop" });
    const pay = shop.getByRole("button", { name: /^(Pay|Paying\.\.\.)$/ });
    await expect(pay).toBeEnabled();

    // The first answer arrives between the two clicks.
    await pay.dblclick({ delay: 300 });

    await expect(shop.getByRole("status", { name: "Payment result" })).toContainText(/paid|rejected/);
    await expect(pay).toBeEnabled();
    expect(sent).toHaveLength(1);
    expect(await orders()).toHaveLength(before.length + 1);
});

test("the shop shows the price that the store answers", async ({ page }) => {
    await page.route("**/api/catalog", (route) =>
        route.fulfill({ json: { items: [{ id: "headphones", name: "Headphones", price_cents: 8100 }] } }),
    );

    await page.goto("/");

    await expect(page.getByRole("region", { name: "Shop" }).getByRole("button", { name: "Headphones" })).toContainText(
        "$81.00",
    );
});
