/**
 * The engine's human protection is the constitution's, restricted to its human-protection rules (AI-02 step 1).
 * The real-engine parity table runs on Postgres in server/storage/ai-human-protection.db.spec.ts.
 */
import { describe, expect, it } from "vitest";
import { MILITARY_POLICY, RULE_ORDER, type AttackInput } from "@shared/aiGovernance";
import { HUMAN_PROTECTION_RULES, humanProtectionEnabled, judgeHumanTarget } from "./humanProtection";

const MIN = 60_000, HOUR = 60 * MIN;
const NOW = 1_800_000_000_000;

/** An AI attack on an established, active human that every rule allows. */
function attack(over: { attacker?: Partial<AttackInput["attacker"]>; target?: Partial<AttackInput["target"]>; world?: Partial<AttackInput["world"]> } = {}): AttackInput {
  return {
    now: NOW,
    actionId: "a1",
    attacker: { faction: "VANGUARD", lastAttackAt: null, inFlight: 0, resources: { iron: 0, fuel: 0 }, officersAvailable: 0, ...over.attacker },
    target: {
      kind: "parcel", ownerKind: "human", ownerFaction: null, affiliation: null, ownedCount: 3, recoveredAt: null,
      lastAttackedAt: null, lastLostParcelAt: null, createdAt: NOW - 10 * 24 * HOUR, lastSeenAt: NOW - MIN, recentAttackerFactions: [],
      ...over.target,
    },
    world: { aiInFlight: 0, recentActionIds: [], ...over.world },
    flags: { humanProtection: true, requireOfficer: false },
  };
}

describe("humanProtectionEnabled", () => {
  it("is off unless exactly true", () => {
    expect(humanProtectionEnabled({})).toBe(false);
    for (const v of ["1", "TRUE", "yes", ""]) expect(humanProtectionEnabled({ AI_HUMAN_PROTECTION: v })).toBe(false);
    expect(humanProtectionEnabled({ AI_HUMAN_PROTECTION: "true" })).toBe(true);
  });
});

describe("judgeHumanTarget", () => {
  it("allows an established, active human with no recent AI pressure", () => {
    expect(judgeHumanTarget(attack())).toEqual({ ok: true });
  });

  it("the human rules are exactly the constitution's, in its order", () => {
    expect([...HUMAN_PROTECTION_RULES]).toEqual(RULE_ORDER.filter((r) => HUMAN_PROTECTION_RULES.includes(r)));
    expect(HUMAN_PROTECTION_RULES).toHaveLength(7);
  });

  const cases: Array<[string, Parameters<typeof attack>[0]]> = [
    ["AFFILIATED_TARGET", { target: { affiliation: "VANGUARD" } }],
    ["LAST_PLOT", { target: { ownedCount: 1 } }],
    ["HUMAN_COOLDOWN", { target: { lastAttackedAt: NOW - 10 * MIN } }],
    ["LOSS_RECOVERY", { target: { lastLostParcelAt: NOW - 40 * MIN } }],
    ["NEW_PLAYER_SHIELD", { target: { createdAt: NOW - 30 * HOUR } }],
    ["OFFLINE_TARGET", { target: { lastSeenAt: NOW - 3 * HOUR } }],
    ["PILE_ON", { target: { recentAttackerFactions: ["KRONOS"] } }],
  ];
  for (const [rule, over] of cases) {
    it(`refuses on ${rule}`, () => {
      expect(judgeHumanTarget(attack(over))).toEqual({ ok: false, reason: rule, allFailures: [rule] });
    });
  }

  it("does not enforce the other units' rules: attacker cooldown, in-flight caps, affordability, Officer, duplicate", () => {
    const busy = attack({
      attacker: { lastAttackAt: NOW - 1000, inFlight: 9, resources: { iron: 0, fuel: 0 }, officersAvailable: 0 },
      world: { aiInFlight: MILITARY_POLICY.maxInFlightGlobal + 5, recentActionIds: ["a1"] },
    });
    expect(judgeHumanTarget(busy)).toEqual({ ok: true });
    // ...but a human rule still refuses beside them, and only the human rules are reported
    expect(judgeHumanTarget({ ...busy, target: { ...busy.target, ownedCount: 1 } })).toEqual({ ok: false, reason: "LAST_PLOT", allFailures: ["LAST_PLOT"] });
  });

  it("has no retaliation exception: a human who attacked this faction keeps every shield", () => {
    // The old engine lifted newcomer, last-plot and loss-recovery for the provoked faction; the constitution does not.
    expect(judgeHumanTarget(attack({ target: { createdAt: NOW - 2 * HOUR, ownedCount: 1 } }))).toMatchObject({ ok: false, reason: "LAST_PLOT", allFailures: ["LAST_PLOT", "NEW_PLAYER_SHIELD"] });
  });

  it("the same faction may follow up on its own target only after the cooldown; another faction waits out the pile-on window", () => {
    expect(judgeHumanTarget(attack({ target: { lastAttackedAt: NOW - 45 * MIN, recentAttackerFactions: ["VANGUARD"] } }))).toEqual({ ok: true });
    expect(judgeHumanTarget(attack({ attacker: { faction: "KRONOS" }, target: { lastAttackedAt: NOW - 45 * MIN, recentAttackerFactions: ["VANGUARD"] } })))
      .toEqual({ ok: false, reason: "PILE_ON", allFailures: ["PILE_ON"] });
  });

  it("AI-owned targets are untouched by the human rules", () => {
    expect(judgeHumanTarget(attack({ target: { ownerKind: "ai", ownerFaction: "KRONOS", createdAt: null, lastSeenAt: null } }))).toEqual({ ok: true });
  });
});
