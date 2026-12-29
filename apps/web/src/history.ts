// The balance and the operations that the page shows, read again and again from GET /history.
import { onScopeDispose, ref, shallowRef } from "vue";
import { call, type Answer } from "./api";
import config from "./config";
import { repeatRead } from "./repeat-read";

/**
 * The first `pages` pages of the history, one after the other along the cursor, so no operation is
 * in two of them. Nothing when one of them cannot be read.
 */
export async function readPages(
    pages: number,
    get: (path: string) => Promise<Answer | undefined>,
): Promise<Shown | undefined> {
    const read: HistoryPage[] = [];
    let cursor: string | null = null;
    do {
        const answer: Answer | undefined = await get(
            cursor === null ? "/history" : `/history?cursor=${encodeURIComponent(cursor)}`,
        );
        if (answer?.status !== 200) return undefined;
        const page = answer.body as HistoryPage;
        read.push(page);
        cursor = page.next_cursor;
    } while (cursor !== null && read.length < pages);

    return {
        balanceCents: read[0]!.balance_cents,
        operations: read.flatMap((page) => page.operations),
        pages: read.length,
        hasMore: cursor !== null,
    };
}

/** What the history holds now. A read that fails leaves what is shown. */
export function useHistory() {
    const shown = shallowRef<Shown>();
    const failed = ref(false);
    let wanted = 1;

    const reader = repeatRead(async () => {
        const read = await readPages(wanted, call);
        failed.value = read === undefined;
        if (read) shown.value = read;
    }, config.pollIntervalMs);
    reader.refresh();
    onScopeDispose(() => reader.stop());

    return {
        shown,
        failed,
        refresh: () => reader.refresh(),
        /** One page more than what is shown, however often it is asked before that page is there. */
        loadMore: () => {
            wanted = (shown.value?.pages ?? 0) + 1;
            reader.refresh();
        },
    };
}

////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Types
////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/** A top-up or order as the store answers it. */
export interface Operation {
    id: string;
    type: "topup" | "order";
    item_name: string | null;
    amount_cents: number;
    status: "pending" | "confirmed" | "failed" | "paid" | "rejected";
    reason: string | null;
    balance_effect_cents: number;
    recovered: boolean;
    created_at: string;
}

export interface Shown {
    balanceCents: number;
    operations: Operation[];
    pages: number;
    hasMore: boolean;
}

interface HistoryPage {
    balance_cents: number;
    operations: Operation[];
    next_cursor: string | null;
}
