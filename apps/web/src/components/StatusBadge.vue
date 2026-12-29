<script setup lang="ts">
import type { Operation } from "../history";

defineProps<{ status: Operation["status"] }>();

/** Every status has an icon beside its label, so the color is never the only signal. */
const ICONS: Record<Operation["status"], string> = {
    pending: "M8 2a6 6 0 1 0 0 12a6 6 0 1 0 0-12M8 5v3l2 2",
    confirmed: "M3 8.5l3.5 3.5L13 4.5",
    failed: "M4 4l8 8M12 4l-8 8",
    paid: "M2 4h12v8H2zM2 7h12",
    rejected: "M8 2a6 6 0 1 0 0 12a6 6 0 1 0 0-12M3.8 3.8l8.4 8.4",
};
</script>

<template>
    <span class="badge" :class="status">
        <svg
            width="14"
            height="14"
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            aria-hidden="true"
        >
            <path :d="ICONS[status]" />
        </svg>
        {{ status }}
    </span>
</template>

<style scoped>
.badge {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 3px 10px;
    border: 1px solid;
    border-radius: 999px;
    font-size: 13px;
    font-weight: 600;
    white-space: nowrap;
}

.pending {
    border-style: dashed;
    background: var(--pend-bg);
    color: var(--pend);
}

.confirmed {
    background: var(--ok-bg);
    color: var(--ok);
}

.failed {
    background: var(--fail-bg);
    color: var(--fail);
}

.paid {
    background: var(--paid-bg);
    color: var(--paid);
}

.rejected {
    background: var(--rej-bg);
    color: var(--rej);
}
</style>
