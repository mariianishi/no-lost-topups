<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, shallowRef } from "vue";
import { call, type Answer } from "../api";
import { attemptsIn } from "../attempts";
import config from "../config";
import { formatMoney } from "../money";
import LineIcon from "./LineIcon.vue";
import SectionCard from "./SectionCard.vue";
import StatusBadge from "./StatusBadge.vue";

/** The store may hold something new. */
const emit = defineEmits<{ answered: [] }>();

const BAG = "M5 8h14l-1 12H6zM9 8V6a3 3 0 0 1 6 0v2";

/** The picture of each item, by its id. The names and prices are the store's to say. */
const ART: Partial<Record<string, { icon: string; tone: string }>> = {
    headphones: { icon: "M4 14v-2a8 8 0 0 1 16 0v2M4 14h4v6H4zM16 14h4v6h-4z", tone: "pink" },
    keyboard: { icon: "M3 6h18v12H3zM7 10h.01M11 10h.01M15 10h.01M8 14h8", tone: "teal" },
    "phone-case": { icon: "M7 3h10v18H7zM10 6h4", tone: "gold" },
};
const OTHER_ART = { icon: BAG, tone: "gold" };

const attempts = attemptsIn(localStorage, config.storage.pay);
const items = shallowRef<Item[]>([]);
const failed = ref(false);
const selected = ref<string>();
const paying = ref(false);
const order = shallowRef<Order>();
const problem = ref("");
let retry: ReturnType<typeof setTimeout> | undefined;

const selectedItem = computed(() => items.value.find((item) => item.id === selected.value));
const message = computed(() => {
    if (order.value?.status !== "paid") return "Insufficient funds. Nothing was debited.";
    const id = order.value.catalog_item_id;
    return `${items.value.find((item) => item.id === id)?.name ?? id} bought`;
});

async function loadCatalog(): Promise<void> {
    const answer = await call("/catalog");
    failed.value = answer?.status !== 200;
    if (answer?.status !== 200) {
        retry = setTimeout(() => void loadCatalog(), config.pollIntervalMs);
        return;
    }
    items.value = (answer.body as { items: Item[] }).items;
    if (!selectedItem.value) selected.value = items.value[0]?.id;
}

/** What to tell the buyer about an answer that is not an order. */
function problemWith(answer: Answer | undefined): string {
    return answer?.status === 400 || answer?.status === 409
        ? "The store refused the request. Press Pay to try again."
        : "No answer from the store. Press Pay to try again.";
}

function select(id: string): void {
    selected.value = id;
    order.value = undefined;
    problem.value = "";
}

async function pay(itemId: string): Promise<void> {
    paying.value = true;
    order.value = undefined;
    problem.value = "";
    const answer = await attempts.send(itemId, (key) =>
        call("/orders", { catalog_item_id: itemId, idempotency_key: key }),
    );
    paying.value = false;
    if (answer?.status === 200 || answer?.status === 201) order.value = answer.body as Order;
    else problem.value = problemWith(answer);
    emit("answered");
}

function clickPay(event: MouseEvent): void {
    // The second click of a double click pays nothing, even once the first is answered.
    if (event.detail > 1 || paying.value || !selectedItem.value) return;
    void pay(selectedItem.value.id);
}

onMounted(() => {
    void loadCatalog();
    // What a reload left unanswered is sent again.
    const saved = attempts.saved();
    if (!saved) return;
    selected.value = saved.value;
    void pay(saved.value);
});

onUnmounted(() => clearTimeout(retry));

////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Types
////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

interface Item {
    id: string;
    name: string;
    price_cents: number;
}

interface Order {
    catalog_item_id: string;
    status: "paid" | "rejected";
}
</script>

<template>
    <SectionCard title="Shop" subtitle="Pick an item, then press Pay" tone="orange" :icon="BAG">
        <p v-if="failed" class="problem" role="alert">Cannot load the shop. Trying again.</p>
        <div v-if="items.length" class="items">
            <button
                v-for="item in items"
                :key="item.id"
                type="button"
                class="item"
                :aria-pressed="item.id === selected"
                :disabled="paying"
                @click="select(item.id)"
            >
                <span class="art" :class="(ART[item.id] ?? OTHER_ART).tone">
                    <LineIcon :path="(ART[item.id] ?? OTHER_ART).icon" :size="24" />
                </span>
                <span class="name">{{ item.name }}</span>
                <span>{{ formatMoney(item.price_cents) }}</span>
                <span class="hint">{{ item.id === selected ? "✓ Selected" : "Select" }}</span>
            </button>
        </div>
        <div class="checkout">
            <button type="button" class="action pay" :disabled="paying || !selectedItem" @click="clickPay">
                {{ paying ? "Paying..." : "Pay" }}
            </button>
            <output aria-label="Payment result" aria-live="polite">
                <template v-if="order">
                    <StatusBadge :status="order.status" />
                    <span>{{ message }}</span>
                </template>
            </output>
            <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
        </div>
    </SectionCard>
</template>

<style scoped>
.items {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 8px;
}

.item {
    display: flex;
    flex-direction: column;
    gap: 4px;
    align-items: flex-start;
    min-width: 0;
    padding: 10px;
    border: 2px solid var(--line);
    border-radius: 10px;
    background: var(--surface);
    color: var(--text);
    text-align: left;
}

.item[aria-pressed="true"] {
    border-color: var(--orange);
    background: var(--selected);
}

.art {
    display: grid;
    place-items: center;
    width: 40px;
    height: 40px;
    border-radius: 10px;
}

.pink {
    background: var(--pink-tint);
    color: var(--pink-ink);
}

.teal {
    background: var(--teal-tint);
    color: var(--teal-ink);
}

.gold {
    background: var(--gold-tint);
    color: var(--gold-ink);
}

.name {
    font-size: 14px;
    font-weight: 600;
}

.hint {
    color: var(--muted);
    font-size: 13px;
}

.checkout {
    display: flex;
    flex-wrap: wrap;
    gap: 14px;
    align-items: center;
}

.pay {
    min-width: 140px;
    padding: 0 28px;
    background: var(--orange);
}

output {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
    align-items: center;
    font-size: 15px;
}

/* An empty result takes no room, so a problem starts beside the button. */
output:empty {
    position: absolute;
}
</style>
