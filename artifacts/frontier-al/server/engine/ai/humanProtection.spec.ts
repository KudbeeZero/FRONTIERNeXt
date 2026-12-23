import { describe, expect, it } from "vitest";
import { aiMayAttackHuman, buildHumanRecords, humanProtectionPolicy, type HumanRecord } from "./humanProtection";

const MIN = 60_000, HOUR = 60 * MIN;
const NOW = 100 * HOUR;
const policy = humanProtectionPolicy({ AI_HUMAN_PROTECTION: "true" });

function human(over: Partial<HumanRecord> = {}): HumanRecord {
  return {
    plots: 5, firstSeenAt: NOW - 10 * 24 * HOUR, attacksLaunched: 3,
    pendingAiAttack: false, lastAiAttackAt: null, lastDefenceLostAt: null,
    attackedFactionAt: new Map(), ...over,
  };
}

describe("humanProtectionPolicy", () => {
  it("is off by default and reads documented defaults", () => {
    expect(humanProtectionPolicy({}).enabled).toBe(false);
    expect(policy).toMatchObject({ cooldownMs: 30 * MIN, lossRecoveryMs: 60 * MIN, newcomerMs: 24 * HOUR, retaliationMs: 2 * HOUR, newcomerMaxPlots: 3 });
    expect(humanProtectionPolicy({ AI_HUMAN_PROTECTION: "true", AI_HUMAN_COOLDOWN_MIN: "5" }).cooldownMs).toBe(5 * MIN);
    expect(humanProtectionPolicy({ AI_HUMAN_COOLDOWN_MIN: "-3" }).cooldownMs).toBe(30 * MIN);
  });
});

describe("aiMayAttackHuman", () => {
  it("allows everything when the policy is off", () => {
    expect(aiMayAttackHuman(human({ plots: 1, pendingAiAttack: true }), "ai", NOW, humanProtectionPolicy({}))).toEqual({ ok: true });
  });
  it("allows an established human with no recent AI pressure", () => {
    expect(aiMayAttackHuman(human(), "ai", NOW, policy)).toEqual({ ok: true });
  });
  it("blocks a second faction piling on, and repeat attacks inside the cooldown", () => {
    expect(aiMayAttackHuman(human({ pendingAiAttack: true }), "ai", NOW, policy)).toEqual({ ok: false, reason: "PILE_ON" });
    expect(aiMayAttackHuman(human({ lastAiAttackAt: NOW - 29 * MIN }), "ai", NOW, policy)).toEqual({ ok: false, reason: "REPEAT_COOLDOWN" });
    expect(aiMayAttackHuman(human({ lastAiAttackAt: NOW - 31 * MIN }), "ai", NOW, policy).ok).toBe(true);
  });
  it("gives a recovery period after a lost defence, which expires", () => {
    expect(aiMayAttackHuman(human({ lastDefenceLostAt: NOW - 59 * MIN }), "ai", NOW, policy)).toEqual({ ok: false, reason: "LOSS_RECOVERY" });
    expect(aiMayAttackHuman(human({ lastDefenceLostAt: NOW - 61 * MIN }), "ai", NOW, policy).ok).toBe(true);
  });
  it("shields newcomers for 24 h only while they stay small and peaceful", () => {
    const fresh = { plots: 2, attacksLaunched: 0, firstSeenAt: NOW - 2 * HOUR };
    expect(aiMayAttackHuman(human(fresh), "ai", NOW, policy)).toEqual({ ok: false, reason: "NEWCOMER" });
    expect(aiMayAttackHuman(human({ ...fresh, firstSeenAt: NOW - 25 * HOUR }), "ai", NOW, policy).ok).toBe(true);
    expect(aiMayAttackHuman(human({ ...fresh, attacksLaunched: 1 }), "ai", NOW, policy).ok).toBe(true);
    expect(aiMayAttackHuman(human({ ...fresh, plots: 4 }), "ai", NOW, policy).ok).toBe(true);
  });
  it("protects a human's last plot", () => {
    expect(aiMayAttackHuman(human({ plots: 1 }), "ai", NOW, policy)).toEqual({ ok: false, reason: "LAST_PLOT" });
  });
  it("cannot be farmed into immunity: attacking a faction lets that faction retaliate", () => {
    const provoked = human({ plots: 1, lastDefenceLostAt: NOW - 5 * MIN, attackedFactionAt: new Map([["kronos", NOW - HOUR]]) });
    expect(aiMayAttackHuman(provoked, "kronos", NOW, policy)).toEqual({ ok: true, retaliation: true });
    expect(aiMayAttackHuman(provoked, "spectre", NOW, policy).ok).toBe(false);
    // Retaliation still respects pile-on and the repeat cooldown.
    expect(aiMayAttackHuman({ ...provoked, pendingAiAttack: true }, "kronos", NOW, policy).ok).toBe(false);
    // The window expires.
    expect(aiMayAttackHuman(human({ plots: 1, attackedFactionAt: new Map([["kronos", NOW - 3 * HOUR]]) }), "kronos", NOW, policy).ok).toBe(false);
  });
});

describe("buildHumanRecords", () => {
  it("folds battles into per-human pressure and provocation", () => {
    const recs = buildHumanRecords({
      humans: [{ id: "h", attacksWon: 1, attacksLost: 0 }],
      plotCount: new Map([["h", 2]]),
      firstSeenAt: new Map([["h", 5]]),
      aiIds: new Set(["kronos", "spectre"]),
      battles: [
        { attackerId: "kronos", defenderId: "h", startTs: 10, resolveTs: 20, status: "resolved", outcome: "attacker_wins" },
        { attackerId: "spectre", defenderId: "h", startTs: 30, resolveTs: 40, status: "pending", outcome: null },
        { attackerId: "h", defenderId: "kronos", startTs: 50, resolveTs: 60, status: "resolved", outcome: "defender_wins" },
        { attackerId: "other", defenderId: "h", startTs: 70, resolveTs: 80, status: "resolved", outcome: "defender_wins" },
      ],
    });
    expect(recs.get("h")).toMatchObject({
      plots: 2, firstSeenAt: 5, attacksLaunched: 1, pendingAiAttack: true,
      lastAiAttackAt: 30, lastDefenceLostAt: 20,
    });
    expect(recs.get("h")!.attackedFactionAt.get("kronos")).toBe(50);
  });
});
