import { describe, expect, it } from "vitest";
import type { Battle, LandParcel, Player } from "@shared/schema";
import type { PersonalCommander } from "@shared/personalCommander";
import {
  attackReadiness,
  deferCeremony,
  describeNamingError,
  evaluatePersonalLead,
  isCeremonyDeferred,
  strikeLeaderStatus,
} from "./personalCommander";
import { resolveLaunchState, type CommanderEvaluation } from "./battlePlanner";

const me = "player-me";
const battle = (attackerId: string, status: Battle["status"]) => ({ id: `${attackerId}-${status}-${Math.random()}`, attackerId, status } as unknown as Battle);
const commander: PersonalCommander = { id: "pc-1", name: "Vesper", createdAt: 1, renamedAt: null, archetype: null };

describe("who leads an attack", () => {
  it("a player with Officers keeps the Officer flow", () => {
    expect(attackReadiness({ officerCount: 2, personalCommander: commander, playerId: me, battles: [] })).toEqual({ kind: "officer" });
  });

  it("a free player with a named Commander leads with it, one attack at a time", () => {
    const ready = attackReadiness({ officerCount: 0, personalCommander: commander, playerId: me, battles: [] });
    expect(ready).toEqual({ kind: "personal", lead: { activeBattles: 0, maxConcurrent: 1, state: "available", lockRemainingMs: 0 } });
  });

  it("a free player without a Commander is asked to name one (not to mint)", () => {
    expect(attackReadiness({ officerCount: 0, personalCommander: null, playerId: me, battles: [] })).toEqual({ kind: "needs_naming" });
    expect(attackReadiness({ officerCount: 0, personalCommander: undefined, playerId: me, battles: [] })).toEqual({ kind: "unknown" });
  });

  it("counts only this player's pending attacks toward the single slot", () => {
    const battles = [battle(me, "resolved"), battle("someone-else", "pending")];
    expect(evaluatePersonalLead(me, battles).state).toBe("available");
    expect(evaluatePersonalLead(me, [...battles, battle(me, "pending")])).toEqual({ activeBattles: 1, maxConcurrent: 1, state: "maxed", lockRemainingMs: 0 });
  });

  it("reports the 12-hour deployment lock after a battle resolves, and readiness once it passes", () => {
    const now = 1_000_000;
    expect(evaluatePersonalLead(me, [], now + 90_000, now)).toMatchObject({ state: "locked", lockRemainingMs: 90_000 });
    expect(evaluatePersonalLead(me, [], now - 1, now)).toMatchObject({ state: "available", lockRemainingMs: 0 });
    const ready = attackReadiness({ officerCount: 0, personalCommander: { ...commander, lockedUntil: now + 5_000 }, playerId: me, battles: [], now });
    expect(ready).toMatchObject({ kind: "personal", lead: { state: "locked" } });
  });
});

describe("launch state with a personal Commander", () => {
  const player = { id: me, iron: 1000, fuel: 1000, crystal: 50, attackCooldownUntil: 0 } as unknown as Player;
  const target = { id: "t", activeBattleId: null } as unknown as LandParcel;
  const base = { target, sourceParcelId: "origin", selectedCommander: null as CommanderEvaluation | null, player, cost: { iron: 10, fuel: 5, crystal: 0 }, attacking: false, now: 1_000 };

  it("is ready with no Officer when the personal Commander is available", () => {
    expect(resolveLaunchState({ ...base, personalLead: { state: "available" } })).toBe("READY_TO_LAUNCH");
  });
  it("shows Maximum Active when the free slot is in use", () => {
    expect(resolveLaunchState({ ...base, personalLead: { state: "maxed" } })).toBe("MAXIMUM_ACTIVE");
    expect(resolveLaunchState({ ...base, personalLead: { state: "locked" } })).toBe("COMMANDER_LOCKED");
  });
  it("still needs a leader when neither an Officer nor a personal Commander exists", () => {
    expect(resolveLaunchState({ ...base, personalLead: null })).toBe("REVIEW_ATTACK");
    expect(resolveLaunchState(base)).toBe("REVIEW_ATTACK");
  });
  it("keeps every other block: cooldown, engaged target, resources", () => {
    expect(resolveLaunchState({ ...base, personalLead: { state: "available" }, player: { ...player, attackCooldownUntil: 5_000 } as Player })).toBe("PLAYER_COOLDOWN");
    expect(resolveLaunchState({ ...base, personalLead: { state: "available" }, target: { ...target, activeBattleId: "b" } as LandParcel })).toBe("TARGET_ALREADY_ENGAGED");
    expect(resolveLaunchState({ ...base, personalLead: { state: "available" }, cost: { iron: 5_000, fuel: 0, crystal: 0 } })).toBe("INSUFFICIENT_RESOURCES");
  });
  it("an Officer's own limits still win over the personal lead", () => {
    const locked = { state: "locked" } as unknown as CommanderEvaluation;
    expect(resolveLaunchState({ ...base, selectedCommander: locked, personalLead: { state: "available" } })).toBe("COMMANDER_LOCKED");
  });
});

describe("naming errors and the Later choice", () => {
  it("shows the server's own sentence when it sends one", () => {
    expect(describeNamingError(new Error('400: {"error":"A Commander\'s name needs at least 2 characters."}'))).toBe("A Commander's name needs at least 2 characters.");
  });
  it("explains an expired session and anything else in plain words", () => {
    expect(describeNamingError(new Error("401: Unauthorized"))).toMatch(/session ended/);
    expect(describeNamingError(new Error("boom"))).toMatch(/Nothing was lost/);
  });
  it("remembers Later per player", () => {
    const store = new Map<string, string>();
    const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
    expect(isCeremonyDeferred("a", storage)).toBe(false);
    deferCeremony("a", storage);
    expect(isCeremonyDeferred("a", storage)).toBe(true);
    expect(isCeremonyDeferred("b", storage)).toBe(false);
  });
});

describe("strikeLeaderStatus", () => {
  const NOW = 1_000_000_000;
  const named = { id: "pc", name: "Vesper", createdAt: 1, renamedAt: null, archetype: null };
  it("says a named Commander is ready to lead the strike", () => {
    const s = strikeLeaderStatus({ officerCount: 0, officersLocked: false, personalCommander: { ...named, lockedUntil: null }, now: NOW });
    expect(s).toEqual({ state: "ready", canStrike: true, remainingMs: 0, label: "Vesper leads this strike" });
  });
  it("shows the regrouping countdown before the player submits, and blocks the strike", () => {
    const s = strikeLeaderStatus({ officerCount: 0, officersLocked: false, personalCommander: { ...named, lockedUntil: NOW + 90 * 60_000 }, now: NOW });
    expect(s.state).toBe("regrouping");
    expect(s.canStrike).toBe(false);
    expect(s.remainingMs).toBe(90 * 60_000);
    expect(s.label).toBe("Your Commander is still leading the last deployment. Ready again in 1h 30m.");
  });
  it("asks an unnamed player to name their free Commander", () => {
    const s = strikeLeaderStatus({ officerCount: 0, officersLocked: false, personalCommander: null, now: NOW });
    expect(s).toMatchObject({ state: "needs_naming", canStrike: false });
  });
  it("leaves Officer selection and locks to the Officer rules", () => {
    expect(strikeLeaderStatus({ officerCount: 2, officersLocked: false, personalCommander: named, now: NOW })).toMatchObject({ state: "officer", canStrike: true });
    expect(strikeLeaderStatus({ officerCount: 2, officersLocked: true, personalCommander: named, now: NOW })).toMatchObject({ state: "officers_locked", canStrike: false });
  });
});

describe("while the Commander has not loaded", () => {
  it("does not tell an established player they have none", () => {
    const status = strikeLeaderStatus({ officerCount: 0, officersLocked: false, personalCommander: undefined, now: 0 });
    expect(status).toMatchObject({ state: "unknown", canStrike: false });
    expect(status.label).not.toMatch(/name/i);
  });
  it("still says so once the server confirms there is none", () => {
    expect(strikeLeaderStatus({ officerCount: 0, officersLocked: false, personalCommander: null, now: 0 }).state).toBe("needs_naming");
  });
  it("needs no Commander for a player with an Officer", () => {
    expect(strikeLeaderStatus({ officerCount: 1, officersLocked: false, personalCommander: undefined, now: 0 }).state).toBe("officer");
  });
});
