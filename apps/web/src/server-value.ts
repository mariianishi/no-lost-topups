// A value that a server holds: read again and again, and changed by the page. The page shows only
// what was answered, and never an older answer in place of a newer one.
import { onScopeDispose, ref, shallowRef } from "vue";
import type { Answer } from "./api";
import config from "./config";
import { repeatRead } from "./repeat-read";

export function useServerValue<T>(read: () => Promise<Answer | undefined>, intervalMs: number = config.pollIntervalMs) {
    const shown = shallowRef<T>();
    const failed = ref(false);
    /** Goes up when a change is sent and when it is answered. */
    let changes = 0;
    let unanswered = 0;
    let lastChange: Promise<unknown> = Promise.resolve();

    const reader = repeatRead(async () => {
        const before = changes;
        const answer = await read();
        // A change was sent or answered meanwhile, so this may be older than what is shown.
        if (before !== changes) return;
        failed.value = answer?.status !== 200;
        if (answer?.status === 200) shown.value = answer.body as T;
    }, intervalMs);
    reader.refresh();
    onScopeDispose(() => reader.stop());

    /**
     * Sends the change once the earlier ones are answered, and says whether it succeeded. The answer
     * is shown if no later change waits.
     */
    function change(send: () => Promise<Answer | undefined>): Promise<boolean> {
        unanswered += 1;
        const done = lastChange.then(async () => {
            changes += 1;
            const answer = await send();
            changes += 1;
            unanswered -= 1;
            const succeeded = answer?.status === 200;
            if (succeeded && unanswered === 0) shown.value = answer.body as T;
            reader.refresh();
            return succeeded;
        });
        lastChange = done;
        return done;
    }

    return { shown, failed, change, refresh: () => reader.refresh() };
}
