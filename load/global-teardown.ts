// Runs once after the load check, also a failed one: leaves the operator delivering and the periodic
// reconciliation on, as the stack starts.
import { request } from "@playwright/test";
import { setScenario, setSchedule } from "../e2e/support.js";

export default async function teardown(): Promise<void> {
    const context = await request.newContext();
    await setSchedule(context, true);
    await setScenario(context, "deliver");
    await context.dispose();
}
