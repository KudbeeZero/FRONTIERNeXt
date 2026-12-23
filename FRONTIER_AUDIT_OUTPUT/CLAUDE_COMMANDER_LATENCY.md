# Commander question latency — measurements and fix (Claude, 2026-12-22)

Local stack only (http://localhost:5000, #314 build, local database). Not production.

## Where the time goes (browser, hardware GPU, 4 questions)
| Question | Total to rendered answer | Click → request sent | Server wait | Download | Long tasks (main thread) |
|---|---|---|---|---|---|
| Most vulnerable territory | 5.3 s | 0.23 s | 3.7 s | 1 ms | 0 ms |
| How is my civilization doing | 6.9 s | 0.11 s | 3.0 s | 1 ms | 113 ms |
| Most vulnerable territory (repeat) | 25.0 s | 0.30 s | 14.3 s | 1 ms | 1,028 ms |
| next | 5.9 s | 0.31 s | 3.0 s | 29 ms | 165 ms |

Verdict: **the server is the bottleneck.** Request initiation, network download and React rendering are small. Main-thread long tasks reach 1 s in the worst case, which is browser-side state refresh and WebGL contention rather than the answer itself. The gap between the server wait and the total time is the terminal's follow-up refresh plus the client's own 14 MB state reloads competing for the same server.

## Server causes (measured with curl, no browser)
1. **Every intelligence question reloads all 21,000 plots from the database.** `/api/actions/commander/ask` called `storage.getGameState()`. A question took 1.7–2.1 s against 0.75–1.0 s for a rules-engine command on the same route.
2. **Every Commander message invalidates the shared world state for everyone.** The ask is a POST, and the stale-on-write middleware treats every POST as a world change. The next world-state read went from 0.37–0.42 s (cached) to 0.78–1.00 s (database reload), 3 of 3 rounds.
3. Each Commander request also builds context from `getSlimGameState()` (all plots again) — not changed yet; candidate for a scoped query (owned plots plus neighbours by latitude band).

## Fix (branch `perf/commander-shared-world` @ `8b51e5a`, pushed, no PR — slots full)
- The ask route answers from the shared state feed (never older than the last write, at most 2 s old). Answers are unchanged: the same `answerCommanderQuestion` scopes the state to the viewer, and its sorts run on copies (checked), so the shared state is never modified.
- Commander chat writes (`/actions/commander/ask`, `/actions/commander/prefs`) no longer mark the world stale. All other writes still do.
- Tests: `stateRoutes.spec.ts` (4 tests; the chat case failed before the change). Typecheck clean; 79 related server tests pass.
- **Not yet verified in the browser:** that needs a build, which would replace the owner's #314 playtest build, and the checkout now belongs to Codex.

## Next (when a slot and the checkout are available)
1. Browser re-measure with the same script (`scratchpad/pw/asklatency.cjs`), target server wait < 1 s.
2. Scope `gatherContext` to owned plots and neighbours instead of every plot.
3. Client: stop the 30 s full-state refetch (14 MB) while the socket delivers changes — the main remaining contention.
