<script setup lang="ts">
import { formatMoney } from "../money";

/** The balance is undefined until the store has answered it. */
defineProps<{ balanceCents: number | undefined }>();
</script>

<template>
    <header class="header">
        <div>
            <h1>Demo store</h1>
            <div class="small">1. Add money &nbsp;→&nbsp; 2. Buy an item &nbsp;→&nbsp; 3. Check the history</div>
        </div>
        <div class="balance">
            <div id="balance-label" class="small">Available balance</div>
            <output aria-labelledby="balance-label" aria-live="polite">{{
                balanceCents === undefined ? "-" : formatMoney(balanceCents)
            }}</output>
        </div>
    </header>
</template>

<style scoped>
.header {
    display: flex;
    flex-wrap: wrap;
    gap: 12px 32px;
    align-items: center;
    justify-content: space-between;
    padding: 14px 24px;
    border-radius: 14px;
    background: linear-gradient(100deg, #312e81, #6d28d9);
    color: #ffffff;
}

h1 {
    margin: 0;
    font-size: 22px;
}

.small {
    color: #e4e0ff;
    font-size: 14px;
}

.balance {
    /* At the right edge also when it has a line of its own. */
    margin-left: auto;
    text-align: right;
}

output {
    display: block;
    font-size: 40px;
    font-weight: 700;
    line-height: 1.1;
}
</style>
