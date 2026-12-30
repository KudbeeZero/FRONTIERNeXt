import { describe, expect, it } from "vitest";
import { COMMANDER_INFO, type Battle, type CommanderAvatar, type LeaderboardEntry, type Player } from "@shared/schema";
import type { PersonalCommander } from "@shared/personalCommander";
import { commandStatus, officerViews, standing } from "./headquarters";

const NOW = 1_800_000_000_000;
const officer = (id: string, over: Partial<CommanderAvatar> = {}) =>
  ({ id, name: `Officer ${id}`, tier: "phantom", attackBonus: 12, defenseBonus: 8, specialAbility: "Cloak", totalKills: 3, ...over }) as CommanderAvatar;
const player = (over: Partial<Player> = {}) => ({ id: "p1", commanders: [], commander: null, ...over }) as unknown as Player;
const personal = { id: "c1", name: "Vesper", lockedUntil: null } as unknown as PersonalCommander;
const attack = (attackerId: string, status = "pending") => ({ attackerId, status }) as Battle;

describe("officers", () => {
  it("keeps the position the server expects, and marks who leads, who is free and who rests", () => {
    const views = officerViews([officer("a"), officer("b"), officer("c", { lockedUntil: NOW + 60_000 })], "b", NOW);
    expect(views.map((v) => [v.index, v.state])).toEqual([[0, "available"], [1, "leading"], [2, "away"]]);
    expect(views[2].blocked).toContain("resting");
    expect(views[0].blocked).toBeNull();
  });
  it("a finished rest no longer blocks", () => expect(officerViews([officer("a", { lockedUntil: NOW - 1 })], null, NOW)[0].state).toBe("available"));
  it("shows the game's own numbers", () => {
    expect(officerViews([officer("a")], null, NOW)[0]).toMatchObject({ attack: 12, defense: 8, kills: 3, attacksAtOnce: COMMANDER_INFO.phantom.maxConcurrentAttacks });
  });
});

describe("command status", () => {
  const at = (over: Partial<Parameters<typeof commandStatus>[0]> = {}) => commandStatus({ player: player(), personal, battles: [], now: NOW, ...over });
  it("is ready with a named commander", () => expect(at()).toMatchObject({ tone: "good", active: 0 }));
  it("asks for a name first", () => expect(at({ personal: null })).toMatchObject({ tone: "warn", title: "No commander yet", limit: 0 }));
  it("does not say there is none while it is still loading", () => {
    const status = at({ personal: undefined });
    expect(status.title).toBe("Reaching your commander");
    expect(`${status.title} ${status.detail}`).not.toMatch(/name your|no commander/i);
  });
  it("counts only this player's running attacks", () => {
    expect(at({ battles: [attack("p2"), attack("p1", "resolved")] }).active).toBe(0);
    expect(at({ battles: [attack("p1")] })).toMatchObject({ active: 1, tone: "warn" });
  });
  it("names the cooldown", () => expect(at({ player: player({ attackCooldownUntil: NOW + 5000 }) }).title).toBe("Forces regrouping"));
  it("says so when every officer rests", () => {
    const o = officer("a", { lockedUntil: NOW + 60_000 });
    expect(at({ player: player({ commanders: [o], commander: o }) }).title).toBe("All officers resting");
  });
});

describe("standing", () => {
  const board = [{ playerId: "x" }, { playerId: "p1" }] as LeaderboardEntry[];
  it("is the player's own place, or nothing", () => {
    expect(standing(board, "p1")).toEqual({ place: 2, of: 2 });
    expect(standing(board, "nobody")).toBeNull();
  });
});
