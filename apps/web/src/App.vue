<script setup lang="ts">
import { computed } from "vue";
import AddMoney from "./components/AddMoney.vue";
import AppHeader from "./components/AppHeader.vue";
import HistorySection from "./components/HistorySection.vue";
import MockOperatorSection from "./components/MockOperatorSection.vue";
import ReconciliationSection from "./components/ReconciliationSection.vue";
import ShopSection from "./components/ShopSection.vue";
import { useHistory } from "./history";

const { shown, failed, refresh, loadMore } = useHistory();

const latestTopup = computed(() => shown.value?.operations.find(({ type }) => type === "topup"));
</script>

<template>
    <main>
        <AppHeader :balance-cents="shown?.balanceCents" />
        <div class="board">
            <div class="col">
                <AddMoney :latest="latestTopup" :loaded="shown !== undefined" @answered="refresh" />
                <ShopSection @answered="refresh" />
            </div>
            <div class="col">
                <HistorySection :shown="shown" :failed="failed" @load-more="loadMore" />
            </div>
            <div class="col right">
                <ReconciliationSection @answered="refresh" />
                <MockOperatorSection />
            </div>
        </div>
    </main>
</template>

<style scoped>
main {
    display: flex;
    flex-direction: column;
    gap: 14px;
    max-width: 1400px;
    margin: 0 auto;
    container-type: inline-size;
}

.board {
    display: grid;
    grid-template-columns: 360px minmax(0, 1fr) 300px;
    gap: 14px;
    align-items: start;
}

.col {
    display: flex;
    flex-direction: column;
    gap: 14px;
    min-width: 0;
    container-type: inline-size;
}

@container (max-width: 1100px) {
    .board {
        grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    }

    .right {
        grid-column: 1 / -1;
    }
}

@container (max-width: 760px) {
    .board {
        grid-template-columns: minmax(0, 1fr);
    }
}
</style>
