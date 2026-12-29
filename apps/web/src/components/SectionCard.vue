<script setup lang="ts">
import { useId } from "vue";
import LineIcon from "./LineIcon.vue";

defineProps<{
    title: string;
    subtitle: string;
    icon: string;
    tone: "blue" | "orange" | "purple" | "teal";
    /** The content meets the header, as the rows of a list do. */
    flush?: boolean;
}>();

const titleId = useId();
</script>

<template>
    <section class="card" :class="tone" :aria-labelledby="titleId">
        <header>
            <span class="icon"><LineIcon :path="icon" :size="22" /></span>
            <div>
                <h2 :id="titleId">{{ title }}</h2>
                <div class="subtitle">{{ subtitle }}</div>
            </div>
        </header>
        <div class="body" :class="{ flush }"><slot /></div>
    </section>
</template>

<style scoped>
.card {
    overflow: hidden;
    border-radius: 14px;
    background: var(--surface);
    box-shadow: 0 1px 4px rgba(27, 31, 59, 0.12);
}

.blue {
    --tone: var(--blue);
    --tint: var(--blue-tint);
}

.orange {
    --tone: var(--orange);
    --tint: var(--orange-tint);
}

.purple {
    --tone: var(--purple);
    --tint: var(--purple-tint);
}

.teal {
    --tone: var(--teal);
    --tint: var(--teal-tint);
}

header {
    display: flex;
    gap: 12px;
    align-items: center;
    padding: 10px 16px;
    border-bottom: 3px solid var(--tone);
    background: var(--tint);
}

.icon {
    display: grid;
    place-items: center;
    flex: none;
    width: 36px;
    height: 36px;
    border-radius: 10px;
    background: var(--tone);
    color: #ffffff;
}

h2 {
    margin: 0;
    font-size: 17px;
}

.subtitle {
    color: var(--muted);
    font-size: 13px;
}

.body {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 14px 16px;
}

.flush {
    gap: 0;
    padding-top: 0;
}
</style>
