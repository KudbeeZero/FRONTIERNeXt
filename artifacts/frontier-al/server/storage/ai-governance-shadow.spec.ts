/**
 * Shadow mode for the AI governance rules (AI-01). The rules are evaluated and counted; nothing is ever blocked.
 * Pure tests: facts are injected, time is injected, no database, no randomness.
 */
import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  shadowEnabled, ShadowState, ShadowTurn, buildAttackInput, foldBattleFacts, type HumanFacts,
} from "./ai-governance-shadow";
import { MILITARY_POLICY } from "../../shared/aiGovernance";

const NOW = 50_000_000_000;
const H = 3_600_000;

const humanFacts = (over: Partial<HumanFacts> = {}): HumanFacts => ({
  affiliation: null, createdAt: NOW - 30 * 24 * H, lastSeenAt: NOW - 60_000,
  lastAttackedAt: null, lastLostParcelAt: null, recentAttackerFactions: [], ...over,
});

interface Rig { turn: ShadowTurn; state: ShadowState; lines: string[]; loads: string[] }
function rig(opts: {
  facts?: HumanFacts | "throw" | "hang"; inFlight?: Record<string, number>; parcels?: any[]; now?: number;
  logWindowMs?: number; factsTimeoutMs?: number; state?: ShadowState;
} = {}): Rig {
  const state = opts.state ?? new ShadowState();
  const lines: string[] = []; const loads: string[] = [];
  const turn = new ShadowTurn({
    now: opts.now ?? NOW,
    aiNameById: new Map([["nexus", "NEXUS-7"], ["spectre", "SPECTRE"], ["kronos", "KRONOS"]]),
    inFlightByAttacker: new Map(Object.entries(opts.inFlight ?? {})),
    parcels: "parcels" in opts ? (opts.parcels as any) : [],
    state,
    sink: (l) => lines.push(l),
    logWindowMs: opts.logWindowMs ?? 0,
    factsTimeoutMs: opts.factsTimeoutMs ?? 1500,
    loadHumanFacts: async (ownerId) => {
      loads.push(ownerId);
      if (opts.facts === "throw") throw new Error("db down");
      if (opts.facts === "hang") return new Promise<HumanFacts>(() => {});
      return opts.facts ?? humanFacts();
    },
  });
  return { turn, state, lines, loads };
}

const attackFacts = (over: Record<string, unknown> = {}): any => ({
  ai: { id: "nexus", name: "NEXUS-7", iron: 500, fuel: 500 },
  target: { parcelId: "p-1", ownerId: "human1", ownerType: "player" },
  ownedCount: 5, recoveredAt: null, aiInFlightTotal: 0, ...over,
});
const parsed = (line: string) => JSON.parse(line.slice(line.indexOf("{")));

describe("shadowEnabled", () => {
  it("is off unless AI_GOVERNANCE_SHADOW is 1 or true", () => {
    expect(shadowEnabled({})).toBe(false);
    expect(shadowEnabled({ AI_GOVERNANCE_SHADOW: "" })).toBe(false);
    expect(shadowEnabled({ AI_GOVERNANCE_SHADOW: "0" })).toBe(false);
    expect(shadowEnabled({ AI_GOVERNANCE_SHADOW: "false" })).toBe(false);
    expect(shadowEnabled({ AI_GOVERNANCE_SHADOW: "1" })).toBe(true);
    expect(shadowEnabled({ AI_GOVERNANCE_SHADOW: "true" })).toBe(true);
  });
});

describe("buildAttackInput", () => {
  const state = new ShadowState();
  const base = { now: NOW, aiNameById: new Map([["spectre", "SPECTRE"]]), inFlight: 0, state };

  it("maps a human target with the faction membership read at attack time", () => {
    const i = buildAttackInput({ ...base, facts: attackFacts(), human: humanFacts({ affiliation: "KRONOS" }) });
    expect(i.target).toMatchObject({ kind: "parcel", ownerKind: "human", affiliation: "KRONOS", ownedCount: 5 });
    expect(i.attacker).toMatchObject({ faction: "NEXUS-7", inFlight: 0, resources: { iron: 500, fuel: 500 }, officersAvailable: 0 });
    expect(i.flags).toEqual({ humanProtection: true, requireOfficer: false });
  });
  it("maps an AI target to its faction name and never to a subplot", () => {
    const i = buildAttackInput({ ...base, facts: attackFacts({ target: { parcelId: "p-2", ownerId: "spectre", ownerType: "ai" }, recoveredAt: NOW - 5 }), human: null });
    expect(i.target).toMatchObject({ kind: "parcel", ownerKind: "ai", ownerFaction: "SPECTRE", recoveredAt: NOW - 5, affiliation: null });
  });
  it("gives each (attacker, target, tick) its own action id", () => {
    const a = buildAttackInput({ ...base, facts: attackFacts(), human: null }).actionId;
    const b = buildAttackInput({ ...base, facts: attackFacts({ target: { parcelId: "p-9", ownerId: "human1", ownerType: "player" } }), human: null }).actionId;
    const c = buildAttackInput({ ...base, now: NOW + 1, facts: attackFacts(), human: null }).actionId;
    expect(new Set([a, b, c]).size).toBe(3);
  });
});

describe("foldBattleFacts", () => {
  const ai = new Map([["nexus", "NEXUS-7"], ["spectre", "SPECTRE"]]);
  const b = (o: Record<string, unknown>): any => ({ attackerId: "nexus", startTs: NOW - 5 * 60_000, resolveTs: NOW + 60_000, status: "pending", outcome: null, ...o });

  it("reads the last AI attack, the last lost defence and the AI factions inside the pile-on window", () => {
    const f = foldBattleFacts([
      b({ attackerId: "nexus", startTs: NOW - 5 * 60_000 }),
      b({ attackerId: "spectre", startTs: NOW - 20 * 60_000, status: "resolved", outcome: "attacker_wins", resolveTs: NOW - 15 * 60_000 }),
      b({ attackerId: "spectre", startTs: NOW - 3 * H, status: "resolved", outcome: "defender_wins", resolveTs: NOW - 3 * H + 60_000 }),
    ], ai, NOW);
    expect(f.lastAttackedAt).toBe(NOW - 5 * 60_000);
    expect(f.lastLostParcelAt).toBe(NOW - 15 * 60_000);
    expect([...f.recentAttackerFactions].sort()).toEqual(["NEXUS-7", "SPECTRE"]);
  });
  it("ignores attackers that are not AI factions and attacks outside the window", () => {
    const f = foldBattleFacts([
      b({ attackerId: "some-human", startTs: NOW - 60_000 }),
      b({ attackerId: "nexus", startTs: NOW - MILITARY_POLICY.pileOnWindowMs - 1, status: "resolved", outcome: "defender_wins" }),
    ], ai, NOW);
    expect(f.recentAttackerFactions).toEqual([]);
    expect(f.lastLostParcelAt).toBeNull();
  });
  it("is empty for no battles", () => {
    expect(foldBattleFacts([], ai, NOW)).toEqual({ lastAttackedAt: null, lastLostParcelAt: null, recentAttackerFactions: [] });
  });
});

describe("ShadowTurn.checkAttack: counts and logs, never blocks", () => {
  it("counts a clean attack as would-allow and logs nothing", async () => {
    const r = rig();
    await r.turn.checkAttack(attackFacts());
    const s = r.state.summary();
    expect(s.attack).toMatchObject({ evaluated: 1, wouldAllow: 1, wouldDeny: 0 });
    expect(r.lines).toEqual([]);
  });

  it("logs exactly one structured line per would-be denial, with rule, faction, target id and every reason", async () => {
    const r = rig({ inFlight: { nexus: 2 }, facts: humanFacts({ lastSeenAt: null }) });
    await r.turn.checkAttack(attackFacts());
    expect(r.lines).toHaveLength(1);
    const line = parsed(r.lines[0]);
    expect(line).toMatchObject({ event: "would_deny", action: "attack", rule: "FACTION_IN_FLIGHT_CAP", faction: "NEXUS-7", target: "p-1" });
    expect(line.reasons).toEqual(["FACTION_IN_FLIGHT_CAP", "OFFLINE_TARGET"]);
  });

  it("never writes a player id or name into the log", async () => {
    const r = rig({ inFlight: { nexus: 1 } });
    await r.turn.checkAttack(attackFacts());
    expect(r.lines.join("\n")).not.toMatch(/human1/);
  });

  it("keeps counters per first reason, per failing rule and per faction", async () => {
    const r = rig({ inFlight: { nexus: 1 }, facts: humanFacts({ lastSeenAt: null }) });
    await r.turn.checkAttack(attackFacts());
    await r.turn.checkAttack(attackFacts({ target: { parcelId: "p-2", ownerId: "human1", ownerType: "player" } }));
    const a = r.state.summary().attack;
    expect(a).toMatchObject({ evaluated: 2, wouldDeny: 2, wouldAllow: 0 });
    expect(a.byFirstReason).toEqual({ FACTION_IN_FLIGHT_CAP: 2 });
    expect(a.byAnyRule).toEqual({ FACTION_IN_FLIGHT_CAP: 2, OFFLINE_TARGET: 2 });
    expect(a.byFaction).toEqual({ "NEXUS-7": 2 });
  });

  it("evaluates human protections with the human's facts (cooldown, new account, pile-on, affiliation)", async () => {
    const r = rig({ facts: humanFacts({ lastAttackedAt: NOW - 60_000, createdAt: NOW - H, recentAttackerFactions: ["SPECTRE"], affiliation: "NEXUS-7" }) });
    await r.turn.checkAttack(attackFacts());
    expect(r.state.summary().attack.byAnyRule).toEqual({ AFFILIATED_TARGET: 1, HUMAN_COOLDOWN: 1, NEW_PLAYER_SHIELD: 1, PILE_ON: 1 });
  });

  it("does not look up human facts for an AI target", async () => {
    const r = rig();
    await r.turn.checkAttack(attackFacts({ target: { parcelId: "p-2", ownerId: "spectre", ownerType: "ai" }, ownedCount: 1 }));
    expect(r.loads).toEqual([]);
    expect(r.state.summary().attack.byFirstReason).toEqual({ LAST_PLOT: 1 });
  });

  it("looks a human up once per tick however many attacks it evaluates", async () => {
    const r = rig();
    await r.turn.checkAttack(attackFacts());
    await r.turn.checkAttack(attackFacts({ target: { parcelId: "p-2", ownerId: "human1", ownerType: "player" } }));
    expect(r.loads).toEqual(["human1"]);
  });

  it("an unreadable human record skips only the human-only rules and says so; it never throws", async () => {
    const r = rig({ facts: "throw", inFlight: { nexus: 1 } });
    await expect(r.turn.checkAttack(attackFacts())).resolves.toBeUndefined();
    const s = r.state.summary();
    expect(s.attack.byAnyRule).toEqual({ FACTION_IN_FLIGHT_CAP: 1 });
    expect(s.humanFactsUnavailable).toBe(1);
  });

  it("a hung lookup is abandoned after the timeout, so the attack is never delayed for long", async () => {
    const r = rig({ facts: "hang", factsTimeoutMs: 25 });
    const t0 = Date.now();
    await r.turn.checkAttack(attackFacts());
    expect(Date.now() - t0).toBeLessThan(1000);
    expect(r.state.summary().humanFactsUnavailable).toBe(1);
  });

  it("a throwing log sink cannot break the caller", async () => {
    const r = rig({ inFlight: { nexus: 1 } });
    (r.turn as any).o.sink = () => { throw new Error("stdout closed"); };
    await expect(r.turn.checkAttack(attackFacts())).resolves.toBeUndefined();
    expect(r.state.summary().attack.wouldDeny).toBe(1);
  });

  it("flags a second evaluation of the same action as a duplicate", async () => {
    const r = rig();
    await r.turn.checkAttack(attackFacts());
    await r.turn.checkAttack(attackFacts());
    expect(r.state.summary().attack.byFirstReason).toEqual({ DUPLICATE_ACTION: 1 });
  });
});

describe("ShadowTurn.noteAttackLaunched: later evaluations see earlier launches", () => {
  it("a second attack by the same faction hits the one-active-attack cap and the cooldown", async () => {
    const r = rig();
    await r.turn.checkAttack(attackFacts());
    r.turn.noteAttackLaunched({ attackerName: "NEXUS-7", attackerId: "nexus", targetOwnerId: "human1", targetOwnerType: "player" });
    await r.turn.checkAttack(attackFacts({ target: { parcelId: "p-2", ownerId: "spectre", ownerType: "ai" } }));
    expect(r.state.summary().attack.byAnyRule).toEqual({ ATTACKER_COOLDOWN: 1, FACTION_IN_FLIGHT_CAP: 1 });
  });
  it("another faction then sees the human already under attack (PILE_ON, HUMAN_COOLDOWN)", async () => {
    const r = rig();
    await r.turn.checkAttack(attackFacts());
    r.turn.noteAttackLaunched({ attackerName: "NEXUS-7", attackerId: "nexus", targetOwnerId: "human1", targetOwnerType: "player" });
    await r.turn.checkAttack(attackFacts({ ai: { id: "spectre", name: "SPECTRE", iron: 500, fuel: 500 }, target: { parcelId: "p-3", ownerId: "human1", ownerType: "player" } }));
    expect(r.state.summary().attack.byAnyRule).toEqual({ HUMAN_COOLDOWN: 1, PILE_ON: 1 });
  });
  it("a faction's cooldown outlives the tick (process state), and a later hour is clear again", async () => {
    const state = new ShadowState();
    const t1 = rig({ state });
    t1.turn.noteAttackLaunched({ attackerName: "NEXUS-7", attackerId: "nexus", targetOwnerId: "x", targetOwnerType: "ai" });
    const soon = rig({ state, now: NOW + 30_000 });
    await soon.turn.checkAttack(attackFacts({ target: { parcelId: "q", ownerId: "spectre", ownerType: "ai" } }));
    expect(soon.state.summary().attack.byAnyRule.ATTACKER_COOLDOWN).toBe(1);
    const later = rig({ state, now: NOW + MILITARY_POLICY.attackerCooldownMs + 1 });
    await later.turn.checkAttack(attackFacts({ target: { parcelId: "q2", ownerId: "spectre", ownerType: "ai" } }));
    expect(later.state.summary().attack.byAnyRule.ATTACKER_COOLDOWN).toBe(1);
  });
});

describe("log throttling (optional; counters stay exact)", () => {
  it("with a window, logs the first denial of a key, then one line carrying how many were suppressed", async () => {
    const state = new ShadowState();
    const lines: string[] = [];
    const mk = (now: number) => rig({ state, now, inFlight: { nexus: 1 }, logWindowMs: 60_000 });
    for (const [i, t] of [0, 1_000, 2_000, 61_000].entries()) {
      const r = mk(NOW + t);
      await r.turn.checkAttack(attackFacts({ target: { parcelId: `p-${i}`, ownerId: "human1", ownerType: "player" } }));
      lines.push(...r.lines);
    }
    expect(lines).toHaveLength(2);
    expect(parsed(lines[1]).suppressed).toBe(2);
    expect(state.summary().attack.wouldDeny).toBe(4);
  });
});

describe("ShadowTurn.checkExpand (human-first policy: 6 a day, 2 h apart, caps, human reserve)", () => {
  /** A world of buyable land (water excluded): AI-owned, human-owned and free plots. */
  const land = (w: { ai?: number; human?: number; free?: number }) => [
    ...Array.from({ length: w.ai ?? 0 }, (_, i) => ({ id: `a${i}`, biome: "plains", ownerId: "ai", ownerType: "ai", purchasePriceAlgo: 1 })),
    ...Array.from({ length: w.human ?? 0 }, (_, i) => ({ id: `h${i}`, biome: "plains", ownerId: "human1", ownerType: "player", purchasePriceAlgo: 1 })),
    ...Array.from({ length: w.free ?? 0 }, (_, i) => ({ id: `f${i}`, biome: "plains", ownerId: null, ownerType: null, purchasePriceAlgo: 1 })),
    ...Array.from({ length: 5 }, (_, i) => ({ id: `w${i}`, biome: "water", ownerId: null, ownerType: null, purchasePriceAlgo: null })),
  ];
  const ex = (over: Record<string, unknown> = {}): any => ({ ai: { name: "NEXUS-7", iron: 500, fuel: 500 }, ownedCount: 10, targetParcelId: "f1", ...over });

  it("allows a first expansion with ample stock and free land", () => {
    const r = rig({ parcels: land({ free: 1000 }) });
    r.turn.checkExpand(ex());
    expect(r.state.summary().expand).toMatchObject({ evaluated: 1, wouldAllow: 1, wouldDeny: 0 });
  });
  it("denies a second purchase inside 2 hours (SPACING), and the sixth-plus within a day (DAILY_LIMIT)", () => {
    const state = new ShadowState();
    for (let k = 0; k < 6; k++) { const r = rig({ state, parcels: land({ free: 1000 }), now: NOW + k * 2 * H }); r.turn.checkExpand(ex()); r.turn.noteExpanded("NEXUS-7"); }
    expect(state.summary().expand.wouldAllow).toBe(6);
    const soon = rig({ state, parcels: land({ free: 1000 }), now: NOW + 10 * H + 30 * 60_000 });
    soon.turn.checkExpand(ex());
    expect(soon.state.summary().expand.byFirstReason).toEqual({ SPACING: 1 });
    const gapOk = rig({ state, parcels: land({ free: 1000 }), now: NOW + 12 * H });
    gapOk.turn.checkExpand(ex());
    expect(gapOk.state.summary().expand.byFirstReason).toEqual({ SPACING: 1, DAILY_LIMIT: 1 });
    const nextDay = rig({ state, parcels: land({ free: 1000 }), now: NOW + 24 * H });
    nextDay.turn.checkExpand(ex());
    expect(nextDay.state.summary().expand.wouldAllow).toBe(7);
  });
  it("denies when the stock cannot pay the progressive cost and keep the reserve (CANNOT_AFFORD)", () => {
    const r = rig({ parcels: land({ free: 1000 }) });
    r.turn.checkExpand(ex({ ai: { name: "NEXUS-7", iron: 39, fuel: 500 } }));
    expect(r.state.summary().expand.byFirstReason).toEqual({ CANNOT_AFFORD: 1 });
  });
  it("derives the caps and the human reserve from the world it was given", () => {
    const tight = rig({ parcels: land({ ai: 50, human: 150, free: 200 }) }); // free land exactly half of buyable
    tight.turn.checkExpand(ex());
    expect(tight.state.summary().expand.byFirstReason).toEqual({ HUMAN_RESERVE: 1 });
    const full = rig({ parcels: land({ ai: 200 }) });
    full.turn.checkExpand(ex());
    expect(full.state.summary().expand.byFirstReason).toEqual({ NO_FREE_LAND: 1 });
  });
  it("logs one line per denial with the faction and the parcel it was about to buy", () => {
    const r = rig({ parcels: land({ free: 1000 }), logWindowMs: 0 });
    r.turn.checkExpand(ex({ ai: { name: "NEXUS-7", iron: 1, fuel: 1 } }));
    expect(parsed(r.lines[0])).toMatchObject({ event: "would_deny", action: "expand", rule: "CANNOT_AFFORD", faction: "NEXUS-7", target: "f1", reasons: ["CANNOT_AFFORD"] });
  });
  it("never throws on a world it cannot read", () => {
    const r = rig({ parcels: undefined as any });
    expect(() => r.turn.checkExpand(ex())).not.toThrow();
  });
});

describe("the shadow times its own calls, so any delay it adds is visible", () => {
  it("counts every call and the time spent inside them (including waiting on a human lookup)", async () => {
    const r = rig({ facts: "hang", factsTimeoutMs: 40, parcels: [] });
    await r.turn.checkAttack(attackFacts());
    r.turn.checkExpand({ ai: { name: "NEXUS-7", iron: 500, fuel: 500 }, ownedCount: 10, targetParcelId: "f1" });
    const t = r.state.summary().shadowTime;
    expect(t.calls).toBe(2);
    expect(t.maxMs).toBeGreaterThanOrEqual(30);          // the abandoned lookup is the longest the shadow ever waits
    expect(t.totalMs).toBeGreaterThanOrEqual(t.maxMs);
    expect(t.maxMs).toBeLessThan(500);                    // bounded by the timeout, not by the hung query
  });
  it("is reset with everything else", async () => {
    const r = rig();
    await r.turn.checkAttack(attackFacts());
    r.state.reset();
    expect(r.state.summary().shadowTime).toEqual({ calls: 0, totalMs: 0, maxMs: 0 });
  });
});

describe("state is bounded and resettable", () => {
  it("keeps at most 500 recent action ids", async () => {
    const state = new ShadowState();
    for (let i = 0; i < 700; i++) { const r = rig({ state, now: NOW + i }); await r.turn.checkAttack(attackFacts({ target: { parcelId: `p-${i}`, ownerId: "spectre", ownerType: "ai" } })); }
    expect(state.recentActionIds.length).toBeLessThanOrEqual(500);
  });
  it("reset clears counters and memory", async () => {
    const state = new ShadowState();
    const r = rig({ state, inFlight: { nexus: 1 } });
    await r.turn.checkAttack(attackFacts());
    state.reset();
    expect(state.summary().attack.evaluated).toBe(0);
    expect(state.recentActionIds).toEqual([]);
  });
});

describe("no randomness and no subplot path", () => {
  it("never calls Math.random", async () => {
    const spy = vi.spyOn(Math, "random");
    const r = rig({ parcels: [], inFlight: { nexus: 1 } });
    await r.turn.checkAttack(attackFacts());
    r.turn.checkExpand({ ai: { name: "NEXUS-7", iron: 500, fuel: 500 }, ownedCount: 10, targetParcelId: "f1" });
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });
  it("the module source has no Math.random", () => {
    const src = readFileSync(join(__dirname, "ai-governance-shadow.ts"), "utf8");
    expect(src).not.toMatch(/Math\.random/);
  });
  it("the AI engine has no subplot code path: it only ever reads and attacks whole parcels", () => {
    const src = readFileSync(join(__dirname, "ai-engine.ts"), "utf8");
    expect(src).not.toMatch(/sub_?parcel|subplot/i);
  });
});
