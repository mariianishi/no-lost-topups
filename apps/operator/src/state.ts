// What the endpoints of one operator share. createApp makes one for each app.
import type { PaymentStore } from "./payments/store.js";
import type { ScenarioSetting } from "./schemas.js";
import type { Webhooks } from "./webhooks.js";

////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Types
////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

export interface OperatorState {
    readonly payments: PaymentStore;
    readonly webhooks: Webhooks;
    /** How new payments are treated. */
    scenario: ScenarioSetting;
}
