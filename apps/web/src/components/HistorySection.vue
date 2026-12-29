<script setup lang="ts">
import type { Shown } from "../history";
import HistoryRow from "./HistoryRow.vue";
import SectionCard from "./SectionCard.vue";

defineProps<{
    /** Undefined until the first read succeeds. */
    shown: Shown | undefined;
    /** Whether the latest read failed. */
    failed: boolean;
}>();
const emit = defineEmits<{ loadMore: [] }>();
</script>

<template>
    <SectionCard
        title="History"
        subtitle="Every top-up and order, newest first"
        tone="purple"
        icon="M12 7v5l3 2M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18"
        flush
    >
        <div class="operations scrollbox" role="group" aria-label="Operations" tabindex="0">
            <template v-if="shown">
                <p v-if="!shown.operations.length" class="empty">No operations yet. Top up to get started.</p>
                <ul v-else>
                    <HistoryRow v-for="operation in shown.operations" :key="operation.id" :operation="operation" />
                </ul>
                <button v-if="shown.hasMore" type="button" @click="emit('loadMore')">Load more</button>
                <p v-else-if="shown.operations.length" class="end">No older operations</p>
            </template>
            <p v-else-if="failed" class="problem failure" role="alert">Cannot load the history. Trying again.</p>
        </div>
    </SectionCard>
</template>

<style scoped>
/*
 * The height does not follow the operations, so the page does not grow with them. The box reaches
 * into the padding of the card, which leaves room inside it for the focus outline of its button.
 */
.operations {
    box-sizing: border-box;
    height: 480px;
    margin: 0 -8px;
    padding: 0 8px 6px;
}

/*
 * The columns of the rows, which each row takes as a subgrid, so that they line up whatever the
 * amounts are. The last one grows for a large amount, so that it is never clipped.
 */
ul {
    display: grid;
    grid-template-columns: 76px minmax(0, 1fr) 112px minmax(80px, max-content);
    column-gap: 10px;
    margin: 0;
    padding: 0;
    list-style: none;
}

/*
 * A narrow row has its own columns: its badge is under the name and its amount at the edge, so the
 * rows line up without shared ones, and a large amount narrows only its own name.
 */
@container (max-width: 500px) {
    ul {
        display: block;
    }
}

p {
    margin: 0;
}

.empty {
    padding: 28px 0 14px;
    border-top: 1px solid var(--line);
    color: var(--muted);
    text-align: center;
}

.failure {
    padding-top: 14px;
}

button {
    width: 100%;
    height: 44px;
    margin-top: 8px;
    border: 1px solid var(--line-strong);
    border-radius: 8px;
    background: var(--surface);
    color: var(--text);
    font-weight: 500;
}

.end {
    padding-top: 12px;
    color: var(--muted);
    font-size: 14px;
    text-align: center;
}
</style>
