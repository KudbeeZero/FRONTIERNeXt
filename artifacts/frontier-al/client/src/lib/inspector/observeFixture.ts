/** TEST FIXTURE: a hand-written `continuum-observe/1` answer for tests only. Nothing here is a game or an engine result. */
import { quantity, rat } from "@shared/continuumShadow";
import { OBSERVE_SCHEMA, observeRow, type ObserveView } from "@shared/continuumObserve";

const BOUND = rat(1n, 10n ** 9n), NONE = rat(0n);
const zero = quantity(NONE);
const split = Object.fromEntries(["iron", "fuel", "crystal", "food", "research"].map((r) => [r, { frontier: zero, continuum: zero }])) as ObserveView["stored"];

const RATES = { iron: 6.4, fuel: 0, crystal: 0, food: 0, research: 0 };
const ledger = (iron: bigint, lost: bigint) => Object.fromEntries(["iron", "fuel", "crystal", "food", "research"].map((r) => [r, { produced: quantity(rat(r === "iron" ? iron : 0n)), overflow: quantity(rat(r === "iron" ? lost : 0n)), collected: zero }])) as NonNullable<ObserveView["ledger"]>;

export function observeView(over: Partial<ObserveView> = {}): ObserveView {
  const iron = observeRow("iron", rat(120n), rat(120n), BOUND, NONE);
  return {
    schema: OBSERVE_SCHEMA, source: "live-local-game", engine: { connected: true, sha: "c".repeat(40), reason: null },
    performance: { gameMs: { median: 12, max: 30, samples: 4 }, hookMs: { median: 1.5, max: 3, samples: 4 }, engineRoundTripMs: null, engineComputeMs: null, ownReadMs: null },
    parcelId: "p1", plotId: 7, ownerId: "me", observedAtMs: "100000", watchingSinceMs: "1000", lastSettledAtMs: "90000", gap: null,
    territory: { biome: "plains", richness: 80, yield: 1, capacity: 300, ratesPerMinute: RATES, buildings: { headquarters: 1 }, construction: null },
    ledger: ledger(120n, 0n),
    total: [iron], stored: split, collected: split, verdict: "equal",
    events: [{ seq: 1, atMs: "60000", kind: "collect", label: "Collect", verdict: "equal", interval: { fromMs: "1000", ratesPerMinute: RATES, capacity: 300, engine: ledger(150n, 30n) }, firstDifference: false, gained: [iron], jump: null, cost: { gameMs: 12, hookMs: 1.5, engine: { events: 1, computeMs: 0.2, roundTripMs: 2 } } }],
    ...over,
  };
}
