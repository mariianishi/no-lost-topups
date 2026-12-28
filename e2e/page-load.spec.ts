import { expect, test } from "@playwright/test";

test("a buyer opens the store and sees its page", async ({ page }) => {
    const pageErrors: Error[] = [];
    page.on("pageerror", (error) => pageErrors.push(error));

    const response = await page.goto("/");

    expect(response?.status()).toBe(200);
    expect(page.viewportSize()).toEqual({ width: 1366, height: 768 });
    await expect(page).toHaveTitle("No Lost Top-ups");
    // The served HTML has no heading, so seeing it means the app's script ran.
    await expect(page.getByRole("heading", { level: 1, name: "No Lost Top-ups", exact: true })).toBeVisible();
    expect(pageErrors).toEqual([]);
});
