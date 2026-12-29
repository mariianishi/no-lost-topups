// The scenario of the mock operator, and the delay that is typed for it.
import config from "./config";

/** The typed delay in whole seconds, or nothing when the operator would not take it. */
export function parseDelay(text: string): number | undefined {
    const seconds = /^\d+$/.test(text) ? Number(text) : undefined;
    return seconds !== undefined && seconds <= config.maxDelaySeconds ? seconds : undefined;
}

////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Types
////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/** As GET and PUT of the scenario of the mock operator take it. */
export interface ScenarioSetting {
    scenario: "deliver" | "delay" | "drop" | "fail";
    delay_seconds: number;
}
