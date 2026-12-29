import { expect, test, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import { API, order, storeRows } from "./support.js";

// The History section of the page of the Compose stack. The orders stay in the demo database.

// A headless browser hides its scrollbars. These tests measure what a buyer sees, with them.
test.use({ launchOptions: { ignoreDefaultArgs: ["--hide-scrollbars"] } });

/** Orders until the buyer has at least this many top-ups and orders. */
async function makeOperations(api: APIRequestContext, count: number): Promise<void> {
    const operations = await storeRows(/* sql */ `
        select id from topup where buyer_id = 1
        union all
        select id from "order" where buyer_id = 1
    `);
    for (let missing = count - operations.length; missing > 0; missing--) await order(api, "phone-case");
}

/** Answers every read of the history with these operations, and says whether there are older ones. */
async function answerHistory(page: Page, operations: unknown[], nextCursor: string | null = null): Promise<void> {
    await page.route("**/api/history*", (route) =>
        route.fulfill({ json: { balance_cents: 0, operations, next_cursor: nextCursor } }),
    );
}

const unsettled = (id: string, status: string, reason: string) => ({
    id,
    type: "topup",
    item_name: null,
    amount_cents: 4000,
    status,
    reason,
    balance_effect_cents: 0,
    recovered: false,
    created_at: "2026-01-01T12:00:00.000Z",
});

const sideways = (page: Page) =>
    page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

const settled = (id: string, type: "topup" | "order", amount: number, status: string, effect: number) => ({
    id,
    type,
    item_name: type === "order" ? "Headphones" : null,
    amount_cents: amount,
    status,
    reason: null,
    balance_effect_cents: effect,
    recovered: false,
    created_at: "2026-01-01T12:00:00.000Z",
});

const paidOrders = (count: number) =>
    Array.from({ length: count }, (_, index) => settled(String(count - index), "order", 8000, "paid", -8000));

/** How high the box is, how much of what it holds is out of view, and the width of its scrollbar. */
const measureBox = (box: Locator) =>
    box.evaluate((element) => ({
        height: element.getBoundingClientRect().height,
        hidden: element.scrollHeight - element.clientHeight,
        below: element.scrollHeight - element.clientHeight - element.scrollTop,
        sideways: element.scrollWidth - element.clientWidth,
        scrollbar: (element as HTMLElement).offsetWidth - element.clientWidth,
        scrolled: element.scrollTop,
    }));

/** Where the badge and the amount of each history row are, and what of a row is drawn over or cut. */
const measureRows = (rows: Locator) =>
    rows.evaluateAll((items) =>
        items.map((item) => {
            /** One box for each line that the text of the element is drawn on. */
            const lines = (element: Element) => {
                const range = document.createRange();
                range.selectNodeContents(element);
                return [...range.getClientRects()].filter((box) => box.width > 0);
            };
            const badge = item.querySelector(".badge > *")!.getBoundingClientRect();
            const effect = item.querySelector(".effect")!;
            const amount = lines(effect);
            const name = [...item.querySelectorAll(".title, .note")].flatMap(lines);
            const tag = item.querySelector(".tag")?.getBoundingClientRect();
            const overlap = (a: DOMRect, b: DOMRect) =>
                a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;
            const row = item.getBoundingClientRect();
            const overlaps = [
                ...name.filter((box) => overlap(box, badge)).map(() => "name and badge"),
                ...name.filter((box) => amount.some((other) => overlap(box, other))).map(() => "name and amount"),
                ...amount.filter((box) => overlap(box, badge)).map(() => "badge and amount"),
                ...(tag && overlap(tag, badge) ? ["tag and badge"] : []),
                ...(tag && amount.some((box) => overlap(box, tag)) ? ["tag and amount"] : []),
                ...(tag && name.some((box) => overlap(box, tag)) ? ["tag and name"] : []),
                ...(tag && (tag.left < row.left - 0.5 || tag.right > row.right + 0.5) ? ["tag outside its row"] : []),
            ];
            return {
                badgeLeft: badge.left,
                amountRight: Math.max(...amount.map((box) => box.right)),
                amountLines: amount.length,
                amountClipped:
                    effect.scrollWidth > effect.clientWidth
                    || amount.some((box) => box.left < row.left - 0.5 || box.right > row.right + 0.5),
                overlaps,
            };
        }),
    );

const spread = (values: number[]) => Math.max(...values) - Math.min(...values);

test("the history loads page by page, and shows a new order with no reload", async ({ page, playwright }) => {
    const api = await playwright.request.newContext({ baseURL: API });
    await makeOperations(api, 40);
    await order(api, "phone-case");
    await page.goto("/");
    const rows = page.getByRole("region", { name: "History" }).getByRole("listitem");
    await expect(rows).toHaveCount(20);

    await page.getByRole("button", { name: "Load more" }).click();

    await expect(rows).toHaveCount(40);
    await expect(rows.first()).toContainText("Order Phone case $30.00");

    await order(api, "keyboard");

    await expect(rows.first()).toContainText("Order Keyboard $80.00", { timeout: 10_000 });
    await expect(rows).toHaveCount(40);
    await api.dispose();
});

test("a top-up that is not credited shows why", async ({ page }) => {
    await answerHistory(page, [
        unsettled("1", "failed", "operator_declined"),
        unsettled("2", "pending", "amount_mismatch"),
    ]);

    await page.goto("/");

    const history = page.getByRole("region", { name: "History" });
    const rows = history.getByRole("listitem");
    await expect(rows).toHaveCount(2);
    for (const text of ["Top-up $40.00", "failed", "operator_declined", "none"]) {
        await expect(rows.nth(0)).toContainText(text);
    }
    for (const text of ["Top-up $40.00", "pending", "amount_mismatch", "none"]) {
        await expect(rows.nth(1)).toContainText(text);
    }
    await expect(history).toContainText("No older operations");
    await expect(history.getByRole("button", { name: "Load more" })).toHaveCount(0);
});

test("a store with no operations says so", async ({ page }) => {
    await answerHistory(page, []);

    await page.goto("/");

    await expect(page.getByRole("status", { name: "Available balance" })).toHaveText("$0.00");
    await expect(page.getByRole("status", { name: "Latest top-up" })).toHaveText("No top-ups yet");
    const history = page.getByRole("region", { name: "History" });
    await expect(history).toContainText("No operations yet. Top up to get started.");
    await expect(history).not.toContainText("No older operations");
    await expect(history.getByRole("button", { name: "Load more" })).toHaveCount(0);
});

test("the badges and amounts of all rows line up, however large an amount is", async ({ page }) => {
    await answerHistory(page, [
        settled("1", "topup", 4000, "confirmed", 4000),
        { ...settled("2", "topup", 100_000, "confirmed", 100_000), recovered: true },
        { ...settled("3", "topup", 2_147_483_647, "confirmed", 2_147_483_647), recovered: true },
        settled("4", "order", 8000, "paid", -8000),
        settled("5", "order", 8000, "rejected", 0),
    ]);
    await page.goto("/");
    const rows = page.getByRole("region", { name: "History" }).getByRole("listitem");
    await expect(rows).toHaveCount(5);
    await expect(rows.locator(".effect")).toHaveText(["+$40.00", "+$1000.00", "+$21474836.47", "-$80.00", "none"]);
    await expect(rows.locator(".tag")).toHaveText(["Recovered", "Recovered"]);

    for (const width of [1366, 1000, 700, 390]) {
        await page.setViewportSize({ width, height: 844 });

        const measured = await measureRows(rows);

        const at = `at ${width}px`;
        const amountLines = measured.map((row) => row.amountLines);
        const clipped = measured.filter((row) => row.amountClipped);
        const overlaps = measured.flatMap((row) => row.overlaps);
        expect.soft(spread(measured.map((row) => row.badgeLeft)), `badge left ${at}`).toBeLessThanOrEqual(0.5);
        expect.soft(spread(measured.map((row) => row.amountRight)), `amount right ${at}`).toBeLessThanOrEqual(0.5);
        expect.soft(amountLines, `amount lines ${at}`).toEqual([1, 1, 1, 1, 1]);
        expect.soft(clipped, `clipped amounts ${at}`).toEqual([]);
        expect.soft(overlaps, `overlaps ${at}`).toEqual([]);
        expect.soft(await sideways(page), `sideways ${at}`).toBe(0);
        // The rows are in a box that scrolls, so the page alone does not show that they fit.
        const box = await measureBox(page.getByRole("group", { name: "Operations" }));
        expect.soft(box.sideways, `box sideways ${at}`).toBeLessThanOrEqual(0);
    }
});

test("the box of the history has one height, however many operations it holds", async ({ page }) => {
    const box = page.getByRole("group", { name: "Operations" });
    const cases = [
        { count: 0, cursor: null, says: "No operations yet. Top up to get started.", overflows: false },
        { count: 2, cursor: null, says: "No older operations", overflows: false },
        { count: 200, cursor: "older", says: "Load more", overflows: true },
    ];

    for (const [width, height] of [
        [1366, 768],
        [390, 844],
    ] as const) {
        await page.setViewportSize({ width, height });
        for (const { count, cursor, says, overflows } of cases) {
            await answerHistory(page, paidOrders(count), cursor);

            await page.goto("/");

            const at = `with ${count} operations at ${width}px`;
            await expect(box).toContainText(says);
            await expect(box.getByRole("listitem")).toHaveCount(count);
            const measured = await measureBox(box);
            expect(Math.abs(measured.height - 480), `height ${at}`).toBeLessThanOrEqual(1);
            expect(measured.hidden > 0, `overflow ${at}`).toBe(overflows);
            expect(measured.scrollbar > 0, `scrollbar ${at}`).toBe(overflows);
            expect(measured.sideways, `box sideways ${at}`).toBeLessThanOrEqual(0);
            expect(await sideways(page), `sideways ${at}`).toBe(0);
        }
    }
});

test("a history that cannot be read says so inside its box", async ({ page }) => {
    await page.route("**/api/history*", (route) => route.fulfill({ status: 500, json: { error: "internal_error" } }));

    await page.goto("/");

    const box = page.getByRole("group", { name: "Operations" });
    await expect(box).toContainText("Cannot load the history. Trying again.");
    expect(Math.abs((await measureBox(box)).height - 480)).toBeLessThanOrEqual(1);
});

test("the history is scrolled with the keyboard, and stays where it was scrolled to", async ({ page }) => {
    await answerHistory(page, paidOrders(200));
    await page.goto("/");
    const box = page.getByRole("group", { name: "Operations" });
    const rows = box.getByRole("listitem");
    await expect(rows).toHaveCount(200);
    const pay = page.getByRole("button", { name: "Pay" });
    await expect(pay).toBeEnabled();
    await pay.focus();

    await page.keyboard.press("Tab");

    await expect(box).toBeFocused();
    await expect(box).toHaveCSS("outline-style", "solid");
    await expect(box).toHaveCSS("outline-width", "3px");
    await expect(rows.nth(199)).not.toBeInViewport();

    await page.keyboard.press("End");

    await expect.poll(async () => (await measureBox(box)).below).toBeLessThanOrEqual(1);
    await expect(rows.nth(199)).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    const { scrolled } = await measureBox(box);
    // Two reads, so the first of them has been shown when the second is answered.
    await page.waitForResponse("**/api/history");
    await page.waitForResponse("**/api/history");
    expect((await measureBox(box)).scrolled).toBe(scrolled);
});

test("the page has three columns on a laptop and one on a phone", async ({ page }) => {
    await page.goto("/");
    const board = page.locator(".board");
    await expect(page.getByRole("region", { name: "History" }).getByRole("listitem").first()).toBeVisible();

    await expect(board).toHaveCSS("grid-template-columns", /^360px [\d.]+px 340px$/);
    const sections = board.locator("> :nth-child(3)").getByRole("heading", { level: 2 });
    await expect(sections).toHaveText([/^Reconciliation/, /^Mock operator/]);
    const [reconciliation, operator] = await board
        .locator("> :nth-child(3) > section")
        .evaluateAll((cards) => cards.map((card) => card.getBoundingClientRect().toJSON() as DOMRect));
    expect(reconciliation!.width).toBe(340);
    expect(operator!.top).toBeGreaterThanOrEqual(reconciliation!.bottom);
    expect(await sideways(page)).toBe(0);

    await page.setViewportSize({ width: 390, height: 844 });

    await expect(board).toHaveCSS("grid-template-columns", /^[\d.]+px$/);
    expect(await sideways(page)).toBe(0);
});
