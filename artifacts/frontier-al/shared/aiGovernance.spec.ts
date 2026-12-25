import { describe, it, expect } from "vitest";
import {
  authorizeAttack, RULE_ORDER, MILITARY_POLICY,
  expansionCost, territoryCaps, mayExpand, TERRITORY_POLICIES,
  officerCommissionCost, canCommissionOfficer,
  type AttackInput, type FactionLedger, type WorldCounts,
} from "./aiGovernance";

const NOW = 10_000_000;
const attack = (over: Partial<AttackInput> = {}): AttackInput => ({
  now: NOW,
  actionId: "act-1",
  attacker: { faction: "NEXUS-7", lastAttackAt: null, inFlight: 0, resources: { iron: 500, fuel: 500 }, officersAvailable: 1 },
  target: { kind: "parcel", ownerKind: "human", ownerFaction: null, affiliation: null, ownedCount: 5, recoveredAt: null, lastAttackedAt: null, lastLostParcelAt: null, createdAt: NOW - 30 * 86_400_000, lastSeenAt: NOW - 60_000, recentAttackerFactions: [] },
  world: { aiInFlight: 0, recentActionIds: [] },
  flags: { humanProtection: true, requireOfficer: false },
  ...over,
});
const tgt = (over: Partial<AttackInput["target"]>) => ({ ...attack().target, ...over });
const att = (over: Partial<AttackInput["attacker"]>) => ({ ...attack().attacker, ...over });

describe("authorizeAttack (candidate military rules; nothing is wired in)", () => {
  it("allows a clean attack", () => expect(authorizeAttack(attack())).toEqual({ ok: true }));
  it("never attacks its own faction, or a human who joined that faction (AFFILIATED_TARGET)", () => {
    expect(authorizeAttack(attack({ target: tgt({ ownerKind: "ai", ownerFaction: "NEXUS-7" }) }))).toMatchObject({ ok: false, reason: "AFFILIATED_TARGET" });
    expect(authorizeAttack(attack({ target: tgt({ affiliation: "NEXUS-7" }) }))).toMatchObject({ ok: false, reason: "AFFILIATED_TARGET" });
    expect(authorizeAttack(attack({ target: tgt({ affiliation: "KRONOS" }) })).ok).toBe(true);
  });
  it("allows only one active attack per faction", () => {
    expect(MILITARY_POLICY.maxInFlightPerFaction).toBe(1);
    expect(authorizeAttack(attack({ attacker: att({ inFlight: 1 }) }))).toMatchObject({ reason: "FACTION_IN_FLIGHT_CAP" });
    expect(authorizeAttack(attack({ attacker: att({ inFlight: 0 }) })).ok).toBe(true);
  });
  it("protects the last plot of a human as well as an AI, with human protection off", () => {
    const off = { humanProtection: false, requireOfficer: false };
    expect(authorizeAttack(attack({ target: tgt({ ownedCount: 1 }), flags: off }))).toMatchObject({ reason: "LAST_PLOT" });
    expect(authorizeAttack(attack({ target: tgt({ ownedCount: 2 }), flags: off })).ok).toBe(true);
  });
  it("refuses a repeated action id (duplicate worker or retry)", () => {
    expect(authorizeAttack(attack({ world: { aiInFlight: 0, recentActionIds: ["act-0", "act-1"] } }))).toMatchObject({ reason: "DUPLICATE_ACTION" });
    expect(authorizeAttack(attack({ world: { aiInFlight: 0, recentActionIds: ["act-0"] } })).ok).toBe(true);
  });
  it("shields new accounts for 48 hours, offline humans and a target another faction is already hitting (protection on)", () => {
    const d = MILITARY_POLICY.newPlayerShieldMs;
    expect(authorizeAttack(attack({ target: tgt({ createdAt: NOW - d + 1 }) }))).toMatchObject({ reason: "NEW_PLAYER_SHIELD" });
    expect(authorizeAttack(attack({ target: tgt({ createdAt: NOW - d }) })).ok).toBe(true);
    expect(authorizeAttack(attack({ target: tgt({ lastSeenAt: NOW - MILITARY_POLICY.offlineAfterMs - 1 }) }))).toMatchObject({ reason: "OFFLINE_TARGET" });
    expect(authorizeAttack(attack({ target: tgt({ lastSeenAt: null }) }))).toMatchObject({ reason: "OFFLINE_TARGET" });
    expect(authorizeAttack(attack({ target: tgt({ recentAttackerFactions: ["SPECTRE"] }) }))).toMatchObject({ reason: "PILE_ON" });
    expect(authorizeAttack(attack({ target: tgt({ recentAttackerFactions: ["NEXUS-7"] }) })).ok).toBe(true);
    const off = { humanProtection: false, requireOfficer: false };
    expect(authorizeAttack(attack({ target: tgt({ createdAt: NOW, lastSeenAt: null, recentAttackerFactions: ["SPECTRE"] }), flags: off })).ok).toBe(true);
  });
  it("spares an AI target's last plot and a recovering AI (LAST_PLOT, RECOVERY_SHIELD)", () => {
    expect(authorizeAttack(attack({ target: tgt({ ownerKind: "ai", ownerFaction: "SPECTRE", ownedCount: 1 }) }))).toMatchObject({ reason: "LAST_PLOT" });
    expect(authorizeAttack(attack({ target: tgt({ ownerKind: "ai", ownerFaction: "SPECTRE", recoveredAt: NOW - 1000 }) }))).toMatchObject({ reason: "RECOVERY_SHIELD" });
  });
  it("enforces the attacker cooldown to the millisecond", () => {
    const cd = MILITARY_POLICY.attackerCooldownMs;
    expect(authorizeAttack(attack({ attacker: att({ lastAttackAt: NOW - cd + 1 }) }))).toMatchObject({ reason: "ATTACKER_COOLDOWN" });
    expect(authorizeAttack(attack({ attacker: att({ lastAttackAt: NOW - cd }) })).ok).toBe(true);
  });
  it("caps unresolved attacks per faction and globally", () => {
    expect(authorizeAttack(attack({ attacker: att({ inFlight: MILITARY_POLICY.maxInFlightPerFaction }) }))).toMatchObject({ reason: "FACTION_IN_FLIGHT_CAP" });
    expect(authorizeAttack(attack({ world: { aiInFlight: MILITARY_POLICY.maxInFlightGlobal, recentActionIds: [] } }))).toMatchObject({ reason: "GLOBAL_IN_FLIGHT_CAP" });
  });
  it("never allows an attack on credit (CANNOT_AFFORD at 30 iron + 20 fuel)", () => {
    expect(authorizeAttack(attack({ attacker: att({ resources: { iron: 29, fuel: 500 } }) }))).toMatchObject({ reason: "CANNOT_AFFORD" });
    expect(authorizeAttack(attack({ attacker: att({ resources: { iron: 30, fuel: 19 } }) }))).toMatchObject({ reason: "CANNOT_AFFORD" });
    expect(authorizeAttack(attack({ attacker: att({ resources: { iron: 30, fuel: 20 } }) })).ok).toBe(true);
  });
  it("human protection only applies when switched on, and uses both windows", () => {
    const recent = tgt({ lastAttackedAt: NOW - MILITARY_POLICY.humanCooldownMs + 1 });
    expect(authorizeAttack(attack({ target: recent }))).toMatchObject({ reason: "HUMAN_COOLDOWN" });
    expect(authorizeAttack(attack({ target: recent, flags: { humanProtection: false, requireOfficer: false } })).ok).toBe(true);
    expect(authorizeAttack(attack({ target: tgt({ lastLostParcelAt: NOW - 1 }) }))).toMatchObject({ reason: "LOSS_RECOVERY" });
  });
  it("requires an available purchased Officer only when that rule is on (OFFICER_UNAVAILABLE)", () => {
    const none = attack({ attacker: att({ officersAvailable: 0 }) });
    expect(authorizeAttack(none).ok).toBe(true);
    expect(authorizeAttack({ ...none, flags: { humanProtection: true, requireOfficer: true } })).toMatchObject({ ok: false, reason: "OFFICER_UNAVAILABLE" });
  });
  it("reports the first failing rule in the documented order, and lists every failure in order", () => {
    const v = authorizeAttack(attack({
      attacker: att({ inFlight: 9, resources: { iron: 0, fuel: 0 }, officersAvailable: 0 }),
      target: tgt({ affiliation: "NEXUS-7" }), flags: { humanProtection: true, requireOfficer: true },
    }));
    expect(v).toMatchObject({ ok: false, reason: "AFFILIATED_TARGET" });
    if (!v.ok) {
      expect(v.allFailures).toEqual(RULE_ORDER.filter((r) => v.allFailures.includes(r)));
      expect(v.allFailures).toEqual(expect.arrayContaining(["FACTION_IN_FLIGHT_CAP", "CANNOT_AFFORD", "OFFICER_UNAVAILABLE"]));
    }
  });
  it("never targets a subplot, whatever else is true (SUBPLOT_TARGET: AI has no subplot system)", () => {
    const subplot = tgt({ kind: "subplot" });
    expect(authorizeAttack(attack({ target: subplot }))).toMatchObject({ ok: false, reason: "SUBPLOT_TARGET" });
    // Not overridable: with every optional flag off and every other check clean, it is still refused.
    const off = { humanProtection: false, requireOfficer: false };
    expect(authorizeAttack(attack({ target: { ...subplot, ownerKind: "ai", ownerFaction: "SPECTRE", ownedCount: 50 }, flags: off }))).toMatchObject({ ok: false, reason: "SUBPLOT_TARGET" });
    // A parcel with the same facts is allowed, so the refusal is about the kind and nothing else.
    expect(authorizeAttack(attack({ target: tgt({ kind: "parcel" }) })).ok).toBe(true);
  });
  it("reports SUBPLOT_TARGET first, ahead of every other failing rule", () => {
    const v = authorizeAttack(attack({ attacker: att({ inFlight: 9 }), target: tgt({ kind: "subplot", affiliation: "NEXUS-7", ownedCount: 1 }) }));
    expect(v).toMatchObject({ ok: false, reason: "SUBPLOT_TARGET" });
    if (!v.ok) expect(v.allFailures).toEqual(expect.arrayContaining(["AFFILIATED_TARGET", "LAST_PLOT", "FACTION_IN_FLIGHT_CAP"]));
    expect(RULE_ORDER[0]).toBe("SUBPLOT_TARGET");
  });
  it("is pure: it does not modify its input", () => {
    const input = attack(); const copy = JSON.stringify(input);
    authorizeAttack(input);
    expect(JSON.stringify(input)).toBe(copy);
  });
});

describe("officer commissioning (paid from earned stock only)", () => {
  it("costs 100 iron, 50 fuel, 10 crystal", () => expect(officerCommissionCost()).toEqual({ iron: 100, fuel: 50, crystal: 10 }));
  it("refuses an unaffordable officer, and a fourth officer", () => {
    expect(canCommissionOfficer({ iron: 99, fuel: 500, crystal: 500 }, 0)).toMatchObject({ ok: false, reason: "CANNOT_AFFORD" });
    expect(canCommissionOfficer({ iron: 100, fuel: 50, crystal: 10 }, 0)).toEqual({ ok: true });
    expect(canCommissionOfficer({ iron: 9999, fuel: 9999, crystal: 9999 }, 3)).toMatchObject({ ok: false, reason: "OFFICER_LIMIT" });
  });
});

const world = (over: Partial<WorldCounts> = {}): WorldCounts => ({ buyable: 19_736, freeLand: 17_000, aiPlots: 2_500, ...over });
const fac = (over: Partial<FactionLedger> = {}): FactionLedger => ({ plots: 100, iron: 10_000, fuel: 10_000, lastExpandH: null, expandedAtH: [], ...over });

describe("territorial governance (candidate; forward-only, nothing is ever confiscated)", () => {
  it("expansion cost is progressive: 10/5 below 100 plots, x2 from 100, x12 at 1,100", () => {
    expect(expansionCost(99, true)).toEqual({ iron: 10, fuel: 5 });
    expect(expansionCost(100, true)).toEqual({ iron: 20, fuel: 10 });
    expect(expansionCost(1100, true)).toEqual({ iron: 120, fuel: 60 });
    expect(expansionCost(1100, false)).toEqual({ iron: 10, fuel: 5 });
  });
  it("theorem: today's per-faction 25% cap with no combined cap lets four AI own every buyable plot", () => {
    const { factionCap, combinedCap } = territoryCaps(TERRITORY_POLICIES.today, world());
    expect(4 * factionCap).toBeGreaterThanOrEqual(world().buyable);
    expect(combinedCap).toBe(Infinity);
  });
  it("human-first caps: combined AI at most 25% of buyable land (4,934), each faction a quarter of that (1,233)", () => {
    expect(territoryCaps(TERRITORY_POLICIES.humanFirst, world())).toEqual({ factionCap: 1233, combinedCap: 4934 });
  });
  it("a faction above its cap is only blocked (FACTION_CAP); the verdict never asks for land to be removed", () => {
    expect(mayExpand(fac({ plots: 1152 }), world(), 0, TERRITORY_POLICIES.strict)).toEqual({ ok: false, reason: "FACTION_CAP" });
    expect(mayExpand(fac({ plots: 1152 }), world(), 0, TERRITORY_POLICIES.humanFirst).ok).toBe(true); // 1,152 < 1,233: nobody is frozen on day one
  });
  it("combined cap and the human free-land reserve block the AI before humans run short", () => {
    expect(mayExpand(fac(), world({ aiPlots: 3150 }), 0, TERRITORY_POLICIES.strict)).toMatchObject({ reason: "COMBINED_CAP" });
    const w = world({ freeLand: Math.ceil(0.5 * 19_736), aiPlots: 100 });
    expect(mayExpand(fac(), w, 0, TERRITORY_POLICIES.humanFirst)).toMatchObject({ reason: "HUMAN_RESERVE" });
  });
  it("no free land at all is the first reason", () => {
    expect(mayExpand(fac({ plots: 5000 }), world({ freeLand: 0 }), 0, TERRITORY_POLICIES.today)).toMatchObject({ reason: "NO_FREE_LAND" });
  });
  it("spacing and daily limits (strict preset)", () => {
    expect(mayExpand(fac({ lastExpandH: 10, expandedAtH: [10] }), world({ aiPlots: 100 }), 12, TERRITORY_POLICIES.strict)).toMatchObject({ reason: "SPACING" });
    const noGap = { ...TERRITORY_POLICIES.strict, minGapH: 0 };
    expect(mayExpand(fac({ lastExpandH: 18, expandedAtH: [0, 6, 12, 18] }), world({ aiPlots: 100 }), 23.5, noGap)).toMatchObject({ reason: "DAILY_LIMIT" });
    expect(mayExpand(fac({ lastExpandH: 18, expandedAtH: [0, 6, 12, 18] }), world({ aiPlots: 100 }), 24, noGap).ok).toBe(true);
    // stamps from the future (a reset clock) do not count against the day
    expect(mayExpand(fac({ lastExpandH: null, expandedAtH: [100, 101, 102, 103] }), world({ aiPlots: 100 }), 5, noGap).ok).toBe(true);
  });
  it("owner pacing (2026-12-24): human-first lets a faction buy at most 6 plots a day, 2 hours apart", () => {
    const p = TERRITORY_POLICIES.humanFirst;
    expect(p).toMatchObject({ minGapH: 2, maxPerDay: 6 });
    expect(mayExpand(fac({ lastExpandH: 10, expandedAtH: [10] }), world(), 11.9, p)).toMatchObject({ reason: "SPACING" });
    expect(mayExpand(fac({ lastExpandH: 10, expandedAtH: [10] }), world(), 12, p).ok).toBe(true);
    const six = [0, 2, 4, 6, 8, 10];
    expect(mayExpand(fac({ lastExpandH: 10, expandedAtH: six }), world(), 12, p)).toMatchObject({ reason: "DAILY_LIMIT" });
    expect(mayExpand(fac({ lastExpandH: 10, expandedAtH: six }), world(), 24, p).ok).toBe(true);
  });
  it("keeps a 30 iron / 20 fuel reserve after the purchase", () => {
    const w = world({ aiPlots: 100 });
    expect(mayExpand(fac({ iron: 39, plots: 10 }), w, 0, TERRITORY_POLICIES.progressive)).toMatchObject({ reason: "CANNOT_AFFORD" });
    expect(mayExpand(fac({ iron: 40, fuel: 25, plots: 10 }), w, 0, TERRITORY_POLICIES.progressive)).toEqual({ ok: true, cost: { iron: 10, fuel: 5 } });
  });
  it("is pure: it does not modify its input", () => {
    const f = fac(), w = world(); const copy = JSON.stringify([f, w]);
    mayExpand(f, w, 5, TERRITORY_POLICIES.humanFirst);
    expect(JSON.stringify([f, w])).toBe(copy);
  });
});
