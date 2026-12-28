// Runs once before the end-to-end tests. The periodic reconciliation would recover or flag the
// top-ups that a test is still working with, so it is off until global-teardown.ts.
import { request } from "@playwright/test";
import { setSchedule } from "./support.js";

export default async function setup(): Promise<void> {
    const context = await request.newContext();
    await setSchedule(context, false);
    await context.dispose();
}
