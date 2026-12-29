<script setup lang="ts">
import { computed } from "vue";
import type { Operation } from "../history";
import { formatEffect, formatMoney } from "../money";
import { formatTime } from "../time";
import LineIcon from "./LineIcon.vue";
import StatusBadge from "./StatusBadge.vue";

const props = defineProps<{ operation: Operation }>();

const ICONS = {
    topup: "M12 5v14M5 12h14",
    order: "M5 8h14l-1 12H6zM9 8V6a3 3 0 0 1 6 0v2",
};

const time = computed(() => formatTime(props.operation.created_at));
const name = computed(() => {
    const { type, item_name, amount_cents } = props.operation;
    return `${type === "topup" ? "Top-up" : `Order ${item_name}`} ${formatMoney(amount_cents)}`;
});
const note = computed(() => (props.operation.status === "rejected" ? "insufficient funds" : props.operation.reason));
</script>

<template>
    <li>
        <div class="time">
            <span class="kind" :class="operation.type"><LineIcon :path="ICONS[operation.type]" :size="18" /></span>
            <span class="clock">{{ time }}</span>
        </div>
        <div class="name">
            <div class="heading">
                <span class="title">{{ name }}</span>
                <span v-if="operation.recovered" class="tag">
                    <svg
                        width="12"
                        height="12"
                        viewBox="0 0 16 16"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="2"
                        aria-hidden="true"
                    >
                        <path d="M13 8a5 5 0 1 1-1.6-3.7M13 2v3h-3" />
                    </svg>
                    Recovered
                </span>
            </div>
            <div v-if="note" class="note">{{ note }}</div>
        </div>
        <div class="badge"><StatusBadge :status="operation.status" /></div>
        <span class="effect" :class="{ none: operation.balance_effect_cents === 0 }">
            {{ formatEffect(operation.balance_effect_cents) }}
        </span>
    </li>
</template>

<style scoped>
li {
    display: grid;
    grid-template-areas: "time name badge effect";
    /* The columns of the list, see HistorySection. */
    grid-template-columns: subgrid;
    grid-column: 1 / -1;
    row-gap: 4px;
    align-items: center;
    padding: 13px 0;
    border-top: 1px solid var(--line);
}

.time {
    display: flex;
    grid-area: time;
    gap: 8px;
    align-items: center;
}

.kind {
    display: grid;
    place-items: center;
    flex: none;
    width: 30px;
    height: 30px;
    border-radius: 8px;
}

.topup {
    background: var(--blue-tint);
    color: var(--blue-ink);
}

.order {
    background: var(--orange-tint);
    color: var(--orange-ink);
}

.clock,
.note {
    color: var(--muted);
    font-size: 13px;
}

.name {
    grid-area: name;
    min-width: 0;
}

.heading {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 8px;
    align-items: center;
}

.title {
    font-weight: 500;
}

.tag {
    display: inline-flex;
    gap: 4px;
    align-items: center;
    padding: 1px 6px;
    border: 1px solid var(--muted);
    border-radius: 4px;
    font-size: 12px;
    font-weight: 600;
    white-space: nowrap;
}

.badge {
    grid-area: badge;
}

.effect {
    grid-area: effect;
    font-weight: 600;
    text-align: right;
}

.none {
    color: var(--muted);
    font-weight: 400;
}

@container (max-width: 500px) {
    li {
        grid-template-areas:
            "time name effect"
            ". badge badge";
        grid-template-columns: 76px minmax(0, 1fr) auto;
        column-gap: 10px;
        align-items: start;
    }
}
</style>
