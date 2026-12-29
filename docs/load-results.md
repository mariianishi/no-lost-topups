# Load results

Part of [README.md](../README.md), section 7.

Load, on one laptop: all 14 targets were met in three runs in a row, each from a reset database, with 100,000 top-ups.

| Target | Three runs |
| --- | --- |
| 50 payments at once: 3 paid, 47 rejected, p95 under 300 ms | p95 69.8, 97.3, 97.4 ms |
| Payment during a reconciliation run: p95 under twice idle, or under 20 ms | 3.3, 3.4, 3.6 ms (idle 1.9, 3.1, 2.6) |
| Burst of 200 webhooks a second: p95 200 ms at most, credited once, backlog gone in 5 s | met |
| Reconciliation run with 100 pending under 5 s, and history page p95 under 100 ms | met |

The payment target during a run was changed after a miss (10.0 ms against idle 3.4 ms) by adding "or under 20 ms".
