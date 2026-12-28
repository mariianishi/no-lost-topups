// Runs once after the end-to-end tests, also failed ones: leaves the periodic reconciliation on, as
// the stack starts with it.
import { request } from "@playwright/test";
import { setSchedule } from "./support.js";

export default async function teardown(): Promise<void> {
    const context = await request.newContext();
    await setSchedule(context, true);
    await context.dispose();
}
