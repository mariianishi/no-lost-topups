import { expect, test, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import { API, balance, resetOperator, setScenario, setSchedule, storeRows, type Topup } from "./support.js";

// The reconciliation section of the page of the Compose stack. The top-ups, ledger entries and runs
// stay in the demo database. The periodic job is off while the tests run, see global-setup.ts.

// A headless browser hides its scrollbars. These tests measure what a buyer sees, with them.
test.use({ launchOptions: { ignoreDefaultArgs: ["--hide-scrollbars"] } });

// What the stack uses when RECONCILIATION_INTERVAL_MS is not set.
const INTERVAL_MS = 30_000;

/** The path of the button's request. The list of the runs has a query, so it is not matched. */
const NEW_RUN = /\/api\/reconciliation\/runs$/;

/** The request of the list of the runs that recovered something. */
const LISTED_RUNS = /\/api\/reconciliation\/runs\?recovered=true$/;

test.beforeEach(async ({ request }) => {
    await resetOperator(request);
});

// Two hooks, so each runs also when the other fails.
test.afterEach(async ({ request }) => {
    await setSchedule(request, false);
});

test.afterEach(async ({ request }) => {
    await resetOperator(request);
});

const money = (cents: number) => `$${(cents / 100).toFixed(2)}`;

function sections(page: Page) {
    const reconciliation = page.getByRole("region", { name: "Reconciliation" });
    return {
        reconciliation,
        lines: reconciliation.getByRole("listitem"),
        firstRow: page.getByRole("region", { name: "History" }).getByRole("listitem").first(),
        shownBalance: page.getByRole("status", { name: "Available balance" }),
    };
}

/** Adds the $50.00 that the field starts with, and returns the top-up. */
async function addMoney(page: Page): Promise<Topup> {
    const answered = page.waitForResponse("**/api/topups");
    await page.getByRole("region", { name: "Add money" }).getByRole("button").click();
    return (await (await answered).json()) as Topup;
}

async function scheduleOf(request: APIRequestContext): Promise<unknown> {
    return (await request.get(`${API}/reconciliation/schedule`)).json();
}

/** A run of the store that recovered this many top-ups of $50.00. */
function runOf(id: number, topups: number) {
    return {
        id: String(id),
        started_at: new Date(Date.UTC(2026, 0, 1, 12, id)).toISOString(),
        recovered: Array.from({ length: topups }, (_, index) => ({ topup_id: `${id}-${index}`, amount_cents: 5000 })),
    };
}

/** Opens the page with the store's list of runs answered by these. */
async function openWith(page: Page, runs: unknown[]): Promise<void> {
    await page.route(LISTED_RUNS, (route) => route.fulfill({ json: { runs, next_cursor: null } }));
    await page.goto("/");
}

/** Opens the page with this many runs of one top-up each in the store's list. */
function openWithRuns(page: Page, count: number): Promise<void> {
    return openWith(
        page,
        Array.from({ length: count }, (_, index) => runOf(count - index, 1)),
    );
}

/** The height of the box, and of what it holds. */
function heights(box: Locator): Promise<{ shown: number; content: number }> {
    return box.evaluate((element) => ({ shown: element.clientHeight, content: element.scrollHeight }));
}

const heightOf = async (element: Locator) => (await element.boundingBox())!.height;

/** How much of what the element holds is out of view to the sides. */
const hiddenSideways = (element: Locator) => element.evaluate((node) => node.scrollWidth - node.clientWidth);

/** How many rows of text each line is drawn on. */
const textRows = (lines: Locator) =>
    lines.evaluateAll((items) =>
        items.map((item) => {
            const range = document.createRange();
            range.selectNodeContents(item);
            return new Set([...range.getClientRects()].map((box) => Math.round(box.top))).size;
        }),
    );

test("a dropped top-up is recovered by the button, and the run names it", async ({ page }) => {
    await page.goto("/");
    const { reconciliation, lines, firstRow, shownBalance } = sections(page);
    const panel = page.getByRole("region", { name: "Mock operator" });
    const dropped = panel.getByRole("radio", { name: /^Webhook dropped/ });
    await dropped.click();
    await expect(dropped).toBeChecked();
    const before = await balance();
    await expect(shownBalance).toHaveText(money(before));
    const topup = await addMoney(page);
    await expect(firstRow).toContainText("pending");

    let sent = 0;
    const released = Promise.withResolvers<void>();
    await page.route(NEW_RUN, async (route) => {
        sent += 1;
        await released.promise;
        await route.continue();
    });
    const button = reconciliation.getByRole("button", { name: /Run reconciliation|Running\.\.\./ });

    await button.dblclick();

    await expect(button).toHaveText("↻ Running...");
    await expect(button).toBeDisabled();
    expect(sent).toBe(1);

    released.resolve();

    await expect(lines.first()).toHaveText(/^Run at \d\d:\d\d, 1 recovered: Top-up \$50\.00$/);
    for (const text of ["confirmed", "Recovered", "+$50.00"]) await expect(firstRow).toContainText(text);
    await expect(shownBalance).toHaveText(money(before + 5000));
    await expect(button).toHaveText("↻ Run reconciliation");
    expect(await storeRows(/* sql */ `select source from ledger_entry where topup_id = '${topup.id}'`)).toEqual([
        { source: "reconciliation" },
    ]);
    expect(sent).toBe(1);

    await page.unroute(NEW_RUN);
    await button.click();

    await expect(lines.first()).toHaveText(/^Run at \d\d:\d\d, nothing to recover$/);
    await expect(lines.nth(1)).toContainText("1 recovered: Top-up $50.00");

    let status = 0;
    await page.route(NEW_RUN, (route) => route.fulfill({ status, json: { error: "test_error" } }));
    for (const [answered, message] of [
        [409, "A run is already in progress"],
        [503, "The payment operator did not answer"],
        [500, "No answer from the store"],
    ] as const) {
        status = answered;

        await button.click();

        const failure = `${message}. Press Run reconciliation to try again.`;
        await expect(reconciliation.getByRole("alert")).toHaveText(failure);
        await expect(button).toBeEnabled();
    }
});

test("with the periodic switch on, a dropped top-up is recovered with no press of Run", async ({ page, request }) => {
    // Up to one interval with the job on, and the rest of the test.
    test.setTimeout(3 * INTERVAL_MS);
    await setScenario(request, "drop");
    await page.goto("/");
    const { reconciliation, lines, firstRow, shownBalance } = sections(page);
    const toggle = reconciliation.getByRole("switch", { name: "Run every 30 seconds" });
    await expect(toggle).toContainText("Off");
    await expect(toggle).not.toBeChecked();
    const before = await balance();
    await addMoney(page);
    await expect(firstRow).toContainText("pending");

    await toggle.click();

    await expect(toggle).toContainText("On");
    await expect(toggle).toBeChecked();
    expect(await scheduleOf(request)).toEqual({ enabled: true, interval_ms: INTERVAL_MS });

    await expect(firstRow).toContainText("Recovered", { timeout: INTERVAL_MS + 10_000 });
    await expect(firstRow).toContainText("confirmed");
    await expect(shownBalance).toHaveText(money(before + 5000));
    await expect(lines.first()).toContainText("1 recovered: Top-up $50.00");

    await toggle.click();

    await expect(toggle).toContainText("Off");
    await expect(toggle).not.toBeChecked();
    expect(await scheduleOf(request)).toEqual({ enabled: false, interval_ms: INTERVAL_MS });

    await page.route("**/api/reconciliation/schedule", (route) =>
        route.request().method() === "PUT"
            ? route.fulfill({ status: 500, json: { error: "internal_error" } })
            : route.continue(),
    );
    await toggle.click();

    await expect(reconciliation.getByRole("alert")).toHaveText("Cannot change the schedule. Try again.");
    await expect(toggle).toContainText("Off");
    await expect(toggle).not.toBeChecked();
});

test("a long list of runs scrolls inside its card, and the Mock operator stays on screen", async ({ page }) => {
    await openWithRuns(page, 20);
    const { reconciliation, lines } = sections(page);
    await expect(lines).toHaveCount(20);

    await expect(page.getByRole("heading", { name: "Mock operator" })).toBeInViewport({ ratio: 1 });
    const { shown, content } = await heights(reconciliation.getByRole("list"));
    expect(shown).toBeLessThan(content);
    const top = (await lines.first().boundingBox())!.y;
    const bottomOf = async (index: number) => {
        const line = (await lines.nth(index).boundingBox())!;
        return line.y + line.height;
    };
    expect(shown).toBeGreaterThanOrEqual((await bottomOf(3)) - top);
    expect(shown).toBeLessThanOrEqual((await bottomOf(5)) - top);
});

test("the list of runs is reached and scrolled with the keyboard", async ({ page }) => {
    await openWithRuns(page, 20);
    const { reconciliation, lines } = sections(page);
    const list = reconciliation.getByRole("list", { name: "Recovered runs" });
    await expect(lines).toHaveCount(20);
    await reconciliation.getByRole("switch").focus();

    await page.keyboard.press("Tab");

    await expect(list).toBeFocused();
    await expect(list).toHaveCSS("outline-style", "solid");
    await expect(list).toHaveCSS("outline-width", "3px");
    await expect(lines.nth(19)).not.toBeInViewport();

    await page.keyboard.press("End");

    await expect(lines.nth(19)).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    // Two reads, so the first of them has been shown when the second is answered.
    await page.waitForResponse(LISTED_RUNS);
    await page.waitForResponse(LISTED_RUNS);
    await expect(lines.nth(19)).toBeInViewport({ ratio: 1 });
});

test("on a phone the list of runs scrolls inside, and the page does not scroll sideways", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openWithRuns(page, 20);
    const { reconciliation, lines } = sections(page);
    const list = reconciliation.getByRole("list", { name: "Recovered runs" });
    await expect(lines).toHaveCount(20);

    const { shown, content } = await heights(list);
    expect(shown).toBeLessThanOrEqual(320);
    expect(shown).toBeLessThan(content);

    await list.focus();
    await page.keyboard.press("End");

    await expect(lines.nth(19)).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test("the list of runs has one height, with no runs, two or twenty, and one row for each", async ({ page }) => {
    const { reconciliation, lines } = sections(page);
    const list = reconciliation.getByRole("list", { name: "Recovered runs" });
    const toggle = reconciliation.getByRole("switch");
    await openWithRuns(page, 0);
    await expect(toggle).toBeVisible();
    await expect(reconciliation).toContainText("No recovered top-ups yet");
    const empty = await heightOf(reconciliation);

    for (const count of [2, 20]) {
        await openWithRuns(page, count);

        await expect(toggle).toBeVisible();
        await expect(lines).toHaveCount(count);
        expect(Math.abs((await heightOf(list)) - 210), `list with ${count}`).toBeLessThanOrEqual(1);
        expect(Math.abs((await heightOf(reconciliation)) - empty), `card with ${count}`).toBeLessThanOrEqual(1);
    }

    expect(await textRows(lines)).toEqual(Array.from({ length: 20 }, () => 1));
    expect(await hiddenSideways(list)).toBeLessThanOrEqual(0);
    // A usual line is shown in full.
    for (const line of await lines.all()) expect(await hiddenSideways(line)).toBeLessThanOrEqual(0);
    // The scrollbar of a list that is longer than its box is on screen with no scrolling.
    expect(
        await list.evaluate((element) => (element as HTMLElement).offsetWidth - element.clientWidth),
    ).toBeGreaterThan(0);
    await expect(page.getByRole("heading", { name: "Mock operator" })).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
});

test("a long run line is cut with an ellipsis on its one row, and nothing scrolls sideways", async ({ page }) => {
    const { reconciliation, lines } = sections(page);
    const list = reconciliation.getByRole("list", { name: "Recovered runs" });
    const [long, usual] = [lines.first(), lines.nth(1)];

    for (const [width, height] of [
        [1366, 768],
        [390, 844],
    ] as const) {
        await page.setViewportSize({ width, height });
        await openWith(page, [runOf(2, 5), runOf(1, 1)]);

        const at = `at ${width}px`;
        await expect(lines).toHaveCount(2);
        expect(await textRows(lines), `rows ${at}`).toEqual([1, 1]);
        expect(Math.abs((await heightOf(long)) - (await heightOf(usual))), `heights ${at}`).toBeLessThanOrEqual(1);
        expect(await hiddenSideways(list), `list ${at}`).toBeLessThanOrEqual(0);
        await expect(long).toHaveCSS("text-overflow", "ellipsis");
        await expect(long).toHaveCSS("overflow-x", "hidden");
        expect(await hiddenSideways(long), `cut ${at}`).toBeGreaterThan(0);
        if (width === 1366) expect(await hiddenSideways(usual), `usual line ${at}`).toBeLessThanOrEqual(0);
        // The whole text is still there, and shows on hover.
        await expect(long).toHaveText(/^Run at \d\d:\d\d, 5 recovered: (Top-up \$50\.00, ){4}Top-up \$50\.00$/);
        await expect(long).toHaveAttribute("title", (await long.textContent())!);
        const pageWidth = await page.evaluate(() => document.documentElement.scrollWidth);
        expect(pageWidth, `page ${at}`).toBeLessThanOrEqual(width);
    }
});

test("with no runs there is no list to focus", async ({ page }) => {
    await openWithRuns(page, 0);
    const { reconciliation } = sections(page);

    await expect(reconciliation).toContainText("No recovered top-ups yet");
    await expect(reconciliation.getByLabel("Recovered runs")).toHaveCount(0);
});
