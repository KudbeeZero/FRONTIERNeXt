/** TEST FIXTURE: a hand-written `continuum-shadow/1` view for tests only. Nothing here is a game or an engine result. */
import { SHADOW_SCHEMA, quantity, rat, row, type ShadowView } from "@shared/continuumShadow";

export const RESOURCES = ["iron", "fuel", "crystal", "food", "research"] as const;

/** A rounding allowance for stored amounts; collected units get none. */
export const BOUND = rat(1n, 10n ** 9n);
const NONE = rat(0n);
const RATES = { iron: 9.8, fuel: 0, crystal: 1.2, food: 5.7, research: 0 };
const same = (value: bigint, bound = BOUND) => RESOURCES.map((r) => row(r, rat(value), rat(value), bound));
const ledgerOf = (produced: bigint, overflow: bigint) => Object.fromEntries(RESOURCES.map((r) => [r, { produced: quantity(rat(produced)), overflow: quantity(rat(overflow)), collected: quantity(rat(0n)) }])) as Record<(typeof RESOURCES)[number], { produced: ReturnType<typeof quantity>; overflow: ReturnType<typeof quantity>; collected: ReturnType<typeof quantity> }>;

export function testView(over: Partial<ShadowView> = {}, engineIron = rat(120n)): ShadowView {
  const stored = RESOURCES.map((r) => (r === "iron" ? row(r, rat(120n), engineIron, BOUND) : row(r, rat(10n), rat(10n), BOUND)));
  return {
    schema: SHADOW_SCHEMA, sessionId: "test-fixture", scenario: "quiet", startedAtMs: "1000000", nowMs: "91000000",
    engine: { connected: true, sha: "b".repeat(40), reason: null },
    territory: {
      biome: "plains", richness: 80, yield: 1.25, capacity: 700, power: { supply: 30, demand: 39, efficiency: 30 / 39 },
      buildings: { headquarters: 2, mine: 2, farm: 1 }, construction: { type: "power_plant", level: 1, startedAt: 90_990_000, completesAt: 91_020_000 },
      ratesPerMinute: RATES, inventory: { iron: 0, fuel: 0, crystal: 0, food: 80, research: 0 },
    },
    stored, collected: same(0n, NONE),
    ledger: RESOURCES.map((resource) => ({ resource, start: quantity(rat(0n)), produced: quantity(rat(150n)), collected: quantity(rat(0n)), overflow: quantity(rat(30n)), stored: quantity(rat(120n)), holds: true })),
    checks: [{ name: "conservation", ok: true, detail: "every resource balances" }],
    verdict: stored[0].verdict,
    steps: [
      { seq: 1, atMs: "4600000", action: { kind: "wait", ms: 3_600_000 }, label: "Away for 1 hour", refused: null, verdict: "equal", firstDifference: null, stored: same(10n),
        interval: { fromMs: "1000000", toMs: "4600000", ratesPerMinute: RATES, capacity: 700, engine: ledgerOf(150n, 30n), gained: same(120n) },
        cost: { gameMs: 4.2, sqlStatements: 6, engine: { events: 1, parseMs: 0.1, prepareMs: 0.2, computeMs: 7.5, roundTripMs: 12 } } },
      { seq: 2, atMs: "91000000", action: { kind: "yield-upgrade" }, label: "Yield upgrade", refused: null, verdict: "different", firstDifference: "stored iron", stored: [row("iron", rat(121n), rat(120n), BOUND)],
        interval: { fromMs: "91000000", toMs: "91000000", ratesPerMinute: RATES, capacity: 700, engine: ledgerOf(0n, 0n), gained: [row("iron", rat(1n), rat(0n), BOUND)] },
        cost: null },
    ],
    actions: [
      { action: { kind: "collect" }, label: "Collect", blocked: null },
      { action: { kind: "build", building: "warehouse" }, label: "Build Warehouse", blocked: "Another building is under construction" },
    ],
    ...over,
  };
}
