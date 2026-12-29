/**
 * Runs the read when asked to, and again so long after each one ends. Reads never overlap, so an
 * older answer never replaces a newer one. Asked while one runs, it runs once more after it, which
 * sees what happened meanwhile. The read must not reject.
 */
export function repeatRead(read: () => Promise<void>, intervalMs: number): RepeatedRead {
    let reading = false;
    let again = false;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    async function run(): Promise<void> {
        clearTimeout(timer);
        reading = true;
        do {
            again = false;
            await read();
        } while (again && !stopped);
        reading = false;
        if (!stopped) timer = setTimeout(() => void run(), intervalMs);
    }

    return {
        refresh() {
            if (reading) again = true;
            else void run();
        },
        stop() {
            stopped = true;
            clearTimeout(timer);
        },
    };
}

////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Types
////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

export interface RepeatedRead {
    refresh(): void;
    stop(): void;
}
