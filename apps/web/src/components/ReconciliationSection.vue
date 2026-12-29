<script setup lang="ts">
import { computed, ref, shallowRef } from "vue";
import { call, put } from "../api";
import { intervalLabel, runLine, runLines, runProblem, type Run, type Schedule } from "../reconciliation";
import { useServerValue } from "../server-value";
import SectionCard from "./SectionCard.vue";

/** The store may hold something new. */
const emit = defineEmits<{ answered: [] }>();

const {
    shown: schedule,
    failed: scheduleUnread,
    change: changeSchedule,
} = useServerValue<Schedule>(() => call("/reconciliation/schedule"));
const {
    shown: listed,
    failed: runsUnread,
    refresh: readRuns,
} = useServerValue<{ runs: Run[] }>(() => call("/reconciliation/runs?recovered=true"));

const running = ref(false);
const runFailure = ref("");
const switchFailure = ref("");
/** The latest run of the button, if it recovered nothing. The list of the store leaves such out. */
const emptyRun = shallowRef<Run>();
let switching = false;

const lines = computed(() => runLines(listed.value?.runs ?? [], emptyRun.value));

async function run(): Promise<void> {
    running.value = true;
    runFailure.value = "";
    const answer = await call("/reconciliation/runs", {});
    running.value = false;
    if (answer?.status === 201) {
        const made = answer.body as Run;
        emptyRun.value = made.recovered.length ? undefined : made;
    } else {
        runFailure.value = runProblem(answer);
    }
    // Also after a failure, because a run can fail after it has recovered something.
    readRuns();
    emit("answered");
}

function clickRun(event: MouseEvent): void {
    // The second click of a double click runs nothing, even once the first is answered.
    if (event.detail > 1 || running.value) return;
    void run();
}

async function toggle(): Promise<void> {
    const current = schedule.value;
    if (!current || switching) return;
    switching = true;
    switchFailure.value = "";
    const changed = await changeSchedule(() => put("/reconciliation/schedule", { enabled: !current.enabled }));
    switching = false;
    if (!changed) switchFailure.value = "Cannot change the schedule. Try again.";
}
</script>

<template>
    <SectionCard
        title="Reconciliation"
        subtitle="Finds top-ups whose confirmation was lost"
        tone="teal"
        icon="M20 11a8 8 0 0 0-14.5-4M4 4v4h4M4 13a8 8 0 0 0 14.5 4M20 20v-4h-4"
    >
        <button type="button" class="action run" :disabled="running" @click="clickRun">
            <span aria-hidden="true">↻</span> {{ running ? "Running..." : "Run reconciliation" }}
        </button>
        <p v-if="runFailure" class="problem" role="alert">{{ runFailure }}</p>
        <button
            v-if="schedule"
            type="button"
            role="switch"
            class="switch"
            :aria-checked="schedule.enabled"
            @click="toggle"
        >
            <span>{{ intervalLabel(schedule.interval_ms) }}</span>
            <span class="track" aria-hidden="true"><span class="knob"></span></span>
            <span class="state" aria-hidden="true">{{ schedule.enabled ? "On" : "Off" }}</span>
        </button>
        <p v-if="switchFailure" class="problem" role="alert">{{ switchFailure }}</p>
        <p v-if="scheduleUnread" class="problem" role="alert">Cannot load the schedule. Trying again.</p>
        <p v-if="runsUnread" class="problem" role="alert">Cannot load the runs. Trying again.</p>
        <div class="runs" aria-live="polite">
            <ul v-if="lines.length" class="scrollbox" tabindex="0" aria-label="Recovered runs">
                <li v-for="made in lines" :key="made.id" :title="runLine(made)">{{ runLine(made) }}</li>
            </ul>
            <p v-else-if="listed" class="none muted">No recovered top-ups yet</p>
        </div>
    </SectionCard>
</template>

<style scoped>
.run {
    width: 100%;
    padding: 0 20px;
    background: var(--teal);
}

.switch {
    display: inline-flex;
    flex-wrap: wrap;
    gap: 10px;
    align-items: center;
    align-self: flex-start;
    min-height: 44px;
    margin-top: 6px;
    padding: 0;
    border: 0;
    background: none;
    color: var(--text);
    text-align: left;
}

.track {
    box-sizing: border-box;
    width: 48px;
    height: 28px;
    padding: 2px;
    border: 2px solid var(--off);
    border-radius: 999px;
    background: var(--surface);
}

.knob {
    display: block;
    width: 20px;
    height: 20px;
    border-radius: 50%;
    background: var(--off);
}

.switch[aria-checked="true"] .track {
    border-color: var(--on);
    background: var(--on);
}

.switch[aria-checked="true"] .knob {
    margin-left: 20px;
    background: #ffffff;
}

.state {
    min-width: 30px;
    font-weight: 700;
}

/*
 * About five runs, with or without any, so the card keeps its height and the mock operator panel
 * under it stays in view.
 */
.runs {
    height: 210px;
    font-size: 15px;
}

ul {
    height: 100%;
    margin: 0;
    padding: 0;
    list-style: none;
}

/* One row for each run. A line too long for it is cut, and shows in full on hover, from its title. */
li {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

li,
.none {
    margin: 0;
    padding: 10px 0;
    border-top: 1px solid var(--line);
}
</style>
