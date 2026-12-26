/** TEST FIXTURE: a hand-written `continuum-observe/2` answer for tests only. Nothing here is a game or an engine result. */
import { quantity, rat } from "@shared/continuumShadow";
import { OBSERVE_SCHEMA, observeRow, type ObserveEvent, type ObserveTerms, type ObserveView } from "@shared/continuumObserve";

const RESOURCES = ["iron", "fuel", "crystal", "food", "research"] as const;
const BOUND = rat(1n, 10n ** 9n), NONE = rat(0n);
const zero = quantity(NONE);
const split = Object.fromEntries(RESOURCES.map((r) => [r, { frontier: zero, continuum: zero }])) as ObserveView["stored"];
const RATES = { iron: 6.4, fuel: 0, crystal: 0, food: 0, research: 0 };
export const TERMS: ObserveTerms = { biome: "plains", richness: 80, yield: 1, ratesPerMinute: RATES, capacity: 300 };
const ledger = (iron: bigint, lost: bigint) => Object.fromEntries(RESOURCES.map((r) => [r, { produced: quantity(rat(r === "iron" ? iron : 0n)), overflow: quantity(rat(r === "iron" ? lost : 0n)), collected: zero }])) as NonNullable<ObserveView["ledger"]>;
const IRON = observeRow("iron", rat(120n), rat(120n), BOUND, NONE);

export function observeEvent(over: Partial<ObserveEvent> = {}): ObserveEvent {
  return {
    seq: 1, id: "748", version: 3, atMs: "60000", atSource: "commit", committedAtUs: "60000123456", lagMs: 4, kind: "collect", label: "Collect",
    verdict: "equal", missingReason: null, firstDifference: false, gained: [IRON], jump: null, terms: { before: TERMS, after: TERMS }, uncertainty: [],
    interval: { fromMs: "1000", ratesPerMinute: RATES, capacity: 300, engine: ledger(150n, 30n) },
    cost: { gameMs: 12, hookMs: 1.5, engine: { events: 1, computeMs: 0.2, roundTripMs: 2 } },
    ...over,
  };
}

export function observeView(over: Partial<ObserveView> = {}): ObserveView {
  return {
    schema: OBSERVE_SCHEMA, source: "live-local-game", engine: { connected: true, sha: "c".repeat(40), reason: null },
    health: {
      feed: { state: "connected", reason: null, commitTimes: true, reconnects: 2, clockSkewMs: 0, queries: 40 },
      engine: { state: "ready", timeouts: 1, malformed: 0, restarts: 0 },
      queues: { changes: { depth: 0, max: 3, limit: 500 }, comparisons: { depth: 1, max: 4, limit: 100 } },
      counts: { received: 9, processed: 9, duplicates: 0, lostChanges: 0, droppedComparisons: 0, reportsMissing: 0 },
    },
    performance: { gameMs: null, hookMs: null, engineRoundTripMs: null, engineComputeMs: null, lagMs: { median: 3, p95: 9, max: 20, samples: 9 }, compareMs: null },
    parcelId: "p1", plotId: 7, ownerId: "me", version: 3, observedAtMs: "100000", stale: false, missingReason: null, watchingSinceMs: "1000", lastSettledAtMs: "90000", gap: null,
    territory: { biome: "plains", richness: 80, yield: 1, capacity: 300, ratesPerMinute: RATES, buildings: { headquarters: 1 }, construction: null },
    ledger: ledger(120n, 0n), total: [IRON], uncertainty: [], stored: split, collected: split, verdict: "equal", events: [observeEvent()],
    ...over,
  };
}
