<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { call, type Answer } from "../api";
import { attemptsIn } from "../attempts";
import config from "../config";
import type { Operation } from "../history";
import { formatAmount, formatMoney, parseAmount } from "../money";
import SectionCard from "./SectionCard.vue";
import StatusBadge from "./StatusBadge.vue";

const props = defineProps<{
    /** The newest top-up among the shown operations. */
    latest: Operation | undefined;
    /** Whether the history has been read, so that no top-up really means none. */
    loaded: boolean;
}>();
/** The store may hold something new. */
const emit = defineEmits<{ answered: [] }>();

const PROBLEMS = {
    not_positive: "Enter an amount greater than $0.00",
    invalid: `Enter an amount like 50.00, up to ${formatMoney(config.amount.maxCents)}`,
};

const attempts = attemptsIn(localStorage, config.storage.addMoney);
const amount = ref<string>(config.amount.initial);
const adding = ref(false);
const problem = ref("");

const note = computed(() => {
    const { latest } = props;
    if (!latest) return "";
    if (latest.reason) return latest.reason;
    if (latest.status === "confirmed") return "Added to your balance";
    return "Waiting for the payment operator";
});

/** What to tell the buyer about the answer, if it is not a success. */
function problemWith(answer: Answer | undefined): string {
    switch (answer?.status) {
        case 200:
        case 201:
            return "";
        case 400:
        case 409:
            return "The store refused the request. Press Add money to try again.";
        case 503:
            return "The payment operator did not answer. Press Add money to try again.";
        default:
            return "No answer from the store. Press Add money to try again.";
    }
}

async function add(cents: number): Promise<void> {
    adding.value = true;
    problem.value = "";
    const answer = await attempts.send(String(cents), (key) =>
        call("/topups", { amount_cents: cents, idempotency_key: key }),
    );
    adding.value = false;
    problem.value = problemWith(answer);
    emit("answered");
}

function submit(): void {
    if (adding.value) return;
    const parsed = parseAmount(amount.value);
    if ("problem" in parsed) problem.value = PROBLEMS[parsed.problem];
    else void add(parsed.cents);
}

/** The second click of a double click submits nothing, even once the first is answered. */
function ignoreSecondClick(event: MouseEvent): void {
    if (event.detail > 1) event.preventDefault();
}

// What a reload left unanswered is sent again.
onMounted(() => {
    const saved = attempts.saved();
    if (!saved) return;
    const cents = Number(saved.value);
    amount.value = formatAmount(cents);
    void add(cents);
});
</script>

<template>
    <SectionCard
        title="Add money"
        subtitle="Top up your balance in USD"
        tone="blue"
        icon="M3 7h18v12H3zM3 7l13-4v4M16 13h2"
    >
        <form @submit.prevent="submit">
            <label class="muted">
                Amount, USD
                <input
                    v-model="amount"
                    name="amount"
                    type="text"
                    inputmode="decimal"
                    autocomplete="off"
                    @input="problem = ''"
                />
            </label>
            <button type="submit" class="action" :disabled="adding" @click="ignoreSecondClick">
                {{ adding ? "Adding..." : "+ Add money" }}
            </button>
        </form>
        <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
        <output aria-label="Latest top-up" aria-live="polite">
            <template v-if="latest">
                <span class="muted">Latest top-up {{ formatMoney(latest.amount_cents) }}</span>
                <StatusBadge :status="latest.status" />
                <span>{{ note }}</span>
            </template>
            <span v-else-if="loaded" class="muted">No top-ups yet</span>
        </output>
    </SectionCard>
</template>

<style scoped>
form {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
    align-items: flex-end;
}

label {
    display: flex;
    flex: 1 1 130px;
    flex-direction: column;
    gap: 6px;
    font-size: 14px;
}

input {
    box-sizing: border-box;
    width: 100%;
    height: 44px;
    padding: 0 12px;
    border: 1px solid var(--input-line);
    border-radius: 8px;
    background: var(--surface);
    color: var(--text);
    font-size: 16px;
}

button {
    /* As wide while adding, so nothing beside it moves. */
    min-width: 145px;
    padding: 0 24px;
    background: var(--blue);
}

output {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
    align-items: center;
    font-size: 15px;
}
</style>
