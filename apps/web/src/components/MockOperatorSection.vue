<script setup lang="ts">
import { ref, useId } from "vue";
import { callScenario } from "../api";
import config from "../config";
import { parseDelay, type ScenarioSetting } from "../operator";
import { useServerValue } from "../server-value";
import LineIcon from "./LineIcon.vue";

const CHOICES: Choice[] = [
    {
        scenario: "deliver",
        label: "Webhook delivered",
        hint: "Success right away",
        icon: "M5 12.5l4.5 4.5L19 7",
        color: "#6ee7b7",
    },
    {
        scenario: "delay",
        label: "Webhook delayed",
        hint: "Arrives after the delay",
        icon: "M12 7v5l3 2M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18",
        color: "#7dd3fc",
    },
    {
        scenario: "drop",
        label: "Webhook dropped",
        hint: "Lost, stays pending",
        icon: "M5 5l14 14M9 4h10v10M15 20H5V10",
        color: "#c4b5fd",
    },
    {
        scenario: "fail",
        label: "Payment failed",
        hint: "Operator declines it",
        icon: "M6 6l12 12M18 6L6 18",
        color: "#fda4af",
    },
];

const { shown, failed, change } = useServerValue<ScenarioSetting>(() => callScenario());

const titleId = useId();
const open = ref(true);
/** The delay as it is typed, until the operator has answered it. */
const draft = ref<string>();
const delayProblem = ref("");
const changeFailure = ref("");
/** What was sent last and is not answered yet, which the next change builds on. */
let intended: ScenarioSetting | undefined;

async function send(setting: ScenarioSetting): Promise<void> {
    intended = setting;
    changeFailure.value = "";
    const changed = await change(() => callScenario(setting));
    if (intended === setting) intended = undefined;
    // The field shows the operator's delay again, unless another one was typed meanwhile.
    if (draft.value !== undefined && parseDelay(draft.value) === setting.delay_seconds) draft.value = undefined;
    changeFailure.value = changed ? "" : "Cannot reach the mock operator. Choose again.";
}

function choose(scenario: ScenarioSetting["scenario"]): void {
    const base = intended ?? shown.value;
    if (!base || base.scenario === scenario) return;
    const typed = draft.value === undefined ? undefined : parseDelay(draft.value);
    void send({ scenario, delay_seconds: typed ?? base.delay_seconds });
}

function type(event: Event): void {
    draft.value = (event.target as HTMLInputElement).value;
    delayProblem.value = "";
}

function commitDelay(): void {
    const base = intended ?? shown.value;
    if (draft.value === undefined || !base) return;
    const seconds = parseDelay(draft.value);
    if (seconds === undefined) {
        delayProblem.value = `Enter a delay from 0 to ${config.maxDelaySeconds} whole seconds`;
    } else if (seconds !== base.delay_seconds) {
        void send({ scenario: base.scenario, delay_seconds: seconds });
    } else if (!intended) {
        draft.value = undefined;
    }
}

////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Types
////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

interface Choice {
    scenario: ScenarioSetting["scenario"];
    label: string;
    hint: string;
    icon: string;
    color: string;
}
</script>

<template>
    <section class="panel" :aria-labelledby="titleId">
        <h2>
            <button type="button" class="head" :aria-expanded="open" @click="open = !open">
                <span class="icon"><LineIcon path="M4 6h16M4 12h16M4 18h16M9 4v4M15 10v4M7 16v4" :size="22" /></span>
                <span class="heading">
                    <span :id="titleId" class="title">Mock operator</span>
                    <span class="dev">DEV TOOL</span>
                </span>
                <span class="toggle">
                    {{ open ? "Hide" : "Show" }} <span aria-hidden="true">{{ open ? "▴" : "▾" }}</span>
                </span>
            </button>
        </h2>
        <div v-if="open" class="body">
            <fieldset>
                <legend>What happens to new top-ups?</legend>
                <label
                    v-for="choice in CHOICES"
                    :key="choice.scenario"
                    class="choice"
                    :class="{ on: shown?.scenario === choice.scenario }"
                >
                    <span class="chip" :style="{ background: choice.color }">
                        <LineIcon :path="choice.icon" :size="16" />
                    </span>
                    <span class="text">
                        <span class="label">{{ choice.label }}</span>
                        <span class="hint">{{ choice.hint }}</span>
                    </span>
                    <!-- Checked only once the operator has answered the choice. -->
                    <input
                        type="radio"
                        name="scenario"
                        :checked="shown?.scenario === choice.scenario"
                        :disabled="!shown"
                        @click.prevent="choose(choice.scenario)"
                    />
                </label>
            </fieldset>
            <label class="delay">
                Delay, seconds (delayed only)
                <input
                    type="number"
                    name="delay_seconds"
                    min="0"
                    :max="config.maxDelaySeconds"
                    step="1"
                    :value="draft ?? shown?.delay_seconds"
                    :disabled="!shown"
                    @input="type"
                    @keydown.enter="commitDelay"
                    @blur="commitDelay"
                />
            </label>
            <p v-if="delayProblem" class="problem" role="alert">{{ delayProblem }}</p>
            <p v-if="changeFailure" class="problem" role="alert">{{ changeFailure }}</p>
            <p v-if="failed" class="problem" role="alert">Cannot reach the mock operator. Trying again.</p>
        </div>
    </section>
</template>

<style scoped>
.panel {
    border: 1px solid var(--op-line);
    border-radius: 14px;
    background: linear-gradient(150deg, var(--op-a), var(--op-b));
    box-shadow: 0 6px 18px rgba(15, 23, 42, 0.25);
    color: var(--op-text);
}

h2 {
    margin: 0;
    font-size: 16px;
}

.head {
    display: flex;
    gap: 12px;
    align-items: center;
    width: 100%;
    min-height: 60px;
    padding: 10px 14px;
    border: 0;
    border-radius: 14px;
    background: none;
    color: inherit;
    text-align: left;
}

.icon {
    display: grid;
    place-items: center;
    flex: none;
    width: 36px;
    height: 36px;
    border-radius: 10px;
    background: linear-gradient(135deg, #2dd4bf, #818cf8);
    color: #0f172a;
}

.heading {
    flex: 1;
    min-width: 0;
}

.title,
.dev,
.label,
.hint {
    display: block;
}

.title {
    font-weight: 600;
}

.dev {
    color: #5eead4;
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.06em;
}

.toggle {
    padding: 4px 12px;
    border: 1px solid var(--op-control-line);
    border-radius: 999px;
    font-size: 13px;
    font-weight: 400;
    white-space: nowrap;
}

.body {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 0 14px 12px;
}

fieldset {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
    margin: 0;
    padding: 0;
    border: 0;
}

legend,
.delay,
.hint {
    color: var(--op-muted);
}

legend {
    padding: 0 0 4px;
    font-size: 13px;
}

.choice {
    display: flex;
    gap: 10px;
    align-items: center;
    box-sizing: border-box;
    min-height: 44px;
    padding: 4px 10px;
    border: 1px solid var(--op-line);
    border-radius: 10px;
    background: rgba(255, 255, 255, 0.04);
    cursor: pointer;
}

.choice.on {
    border-color: #2dd4bf;
    background: rgba(45, 212, 191, 0.16);
}

.chip {
    display: grid;
    place-items: center;
    flex: none;
    width: 28px;
    height: 28px;
    border-radius: 8px;
    color: #0f172a;
}

.text {
    flex: 1;
    min-width: 0;
}

.label {
    font-size: 13px;
    font-weight: 600;
}

.hint {
    font-size: 12px;
}

input[type="radio"] {
    width: 16px;
    height: 16px;
    margin: 0;
    accent-color: #2dd4bf;
}

.delay {
    display: flex;
    gap: 10px;
    align-items: center;
    justify-content: space-between;
    font-size: 13px;
}

.delay input {
    box-sizing: border-box;
    flex: none;
    width: 80px;
    height: 44px;
    padding: 0 10px;
    border: 1px solid var(--op-control-line);
    border-radius: 8px;
    background: var(--op-input);
    color: var(--op-text);
    font-size: 15px;
}
</style>
