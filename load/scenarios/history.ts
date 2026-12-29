// The pages of the history, one after the other, from the newest one on.
import { API } from "../../e2e/support.js";
import config from "../config.js";
import { formatLimit, formatMs, isWithin, p95 as p95Of } from "../report.js";
import { send } from "../requests.js";
import type { Scenario } from "../scenario.js";

const { pages, p95 } = config.history;

const TARGETS = {
    p95: { label: "history page", target: `p95 ${formatLimit(p95)}, ${pages} pages` },
};

export const history: Scenario = {
    title: `history: ${pages} pages by next_cursor`,
    targets: Object.values(TARGETS),
    measure: async ({ tally, record, noteCounts }) => {
        await noteCounts();

        const samples: number[] = [];
        let read = 0;
        let cursor: string | null = "";
        while (samples.length < pages && cursor !== null) {
            const query = cursor === "" ? "" : `?cursor=${encodeURIComponent(cursor)}`;
            const { status, body, ms } = await send(tally, `${API}/history${query}`);
            samples.push(ms);
            if (status !== 200) break;
            read += 1;
            cursor = (JSON.parse(body) as { next_cursor: string | null }).next_cursor;
        }

        record(TARGETS.p95, {
            measured: `p95 ${formatMs(p95Of(samples))}, ${samples.length} samples, ${read} pages read`,
            met: read === pages && isWithin(p95Of(samples), p95),
        });
    },
};
