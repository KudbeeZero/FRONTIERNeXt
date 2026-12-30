import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { currentScene, openReplay, replayFor, steer, type ReplayArchive } from "@shared/battleReplay";
import { FolderStore } from "../../objectStore/store";
import { hashSeed } from "./random";
import { buildReplayArchive, checkReplay, loadReplay, saveReplay, type FinishedBattle } from "./replayArchive";
import { resolveBattleFromPowers } from "./resolve";

/** A synthetic battle, settled by the real engine. */
function battle(id = "battle-1", attackerPower = 150, defenderPower = 60): FinishedBattle {
  const startTs = 1_797_000_000_000, r = resolveBattleFromPowers(attackerPower, defenderPower, hashSeed(id, startTs)), won = r.outcome === "attacker_wins";
  return {
    id, startTs, attackerPower, defenderPower, troops: 10, burned: { iron: 60, fuel: 25, crystal: 0 }, led: true, influenceDamage: won ? 20 : 0,
    snapshot: { profile: { targetDefense: { defenseLevel: 2, biome: "mountain", improvements: [{ type: "turret", level: 2 }, { type: "farm", level: 1 }], orbitalHazardActive: false }, modifiers: [{ source: "debuff.morale", kind: "multiplier", scope: "attacker", value: 75 }] } } as never,
    replay: { attackerName: "Ann", defenderName: "Bo", randFactor: r.randFactor, outcome: r.outcome, plotId: 7, biome: "mountain", spoils: won ? { iron: 30, fuel: 12, crystal: 0 } : { iron: 0, fuel: 0, crystal: 0 }, resolvedAt: startTs + 600_000 },
    meanwhile: [{ ts: startTs + 90_000, side: "defender", text: "Bo built a wall" }, { ts: startTs + 30_000, side: "attacker", text: "Ann collected" }, { ts: startTs + 900_000, side: "attacker", text: "too late" }],
  };
}
let dir: string, store: FolderStore;
beforeAll(async () => { dir = await mkdtemp(path.join(os.tmpdir(), "frontier-replay-")); store = new FolderStore(dir); });
afterAll(() => rm(dir, { recursive: true, force: true }));

describe("a replay archive", () => {
  it("tells the battle in order, and says what each event rests on", () => {
    const a = buildReplayArchive(battle());
    expect(a.events.map((e) => e.seq)).toEqual(a.events.map((_, i) => i));
    expect(a.events.map((e) => e.at)).toEqual([...a.events.map((e) => e.at)].sort((x, y) => x - y));
    expect(a.events.map((e) => `${e.kind} ${e.basis}`)).toEqual([
      "launched launch", "strength launch", "morale rules", "defence rules", "defence rules", "terrain rules",
      "meanwhile recorded", "meanwhile recorded", "chance settled", "outcome settled", "spoils settled", "influence settled"]);
    // Nothing here is a march, a hit or a loss: the engine knows none, so the archive must not either.
    expect(JSON.stringify(a)).not.toMatch(/too late|march|casualt|destroyed/i);
    expect(checkReplay(a)).toBeNull();
    expect(buildReplayArchive(battle())).toEqual(a);
  });
  it("also tells a lost raid, and one without a launch snapshot", () => {
    const lost = buildReplayArchive({ ...battle("b", 20, 90), snapshot: null });
    expect(lost.outcome).toBe("defender_wins");
    expect(lost.events.map((e) => e.kind)).toEqual(["launched", "strength", "meanwhile", "meanwhile", "chance", "outcome"]);
    expect(lost.works).toBeUndefined();
    expect(checkReplay(lost)).toBeNull();
  });
  it("notices any change, and a result that its own strengths do not give", () => {
    const a = buildReplayArchive(battle());
    expect(checkReplay({ ...a, chance: a.chance + 1 })).toBe("changed");
    expect(checkReplay({ ...a, spoils: { iron: 9999, fuel: 0, crystal: 0 } })).toBe("changed");
    expect(checkReplay({ ...a, format: "frontier-replay/9" } as never)).toBe("unknown format");
    const b = battle(), forged = buildReplayArchive({ ...b, replay: { ...b.replay, outcome: "defender_wins" } });
    expect(checkReplay(forged)).toBe("result does not follow from the rules");
  });
  it("shows a spectator no forces, spoils, works or preparations, and each side only its own preparations", () => {
    const a = buildReplayArchive(battle()), seen = replayFor(a, "spectator");
    expect(seen.events.map((e) => e.kind)).toEqual(["launched", "chance", "outcome"]);
    expect(JSON.stringify(seen)).not.toMatch(/troops|"iron"|Turret|wall|collected|seed|integrity/);
    expect(JSON.stringify(replayFor(a, "attacker"))).not.toMatch(/wall|seed|integrity/);
    expect(JSON.stringify(replayFor(a, "defender"))).not.toMatch(/collected|seed/);
    expect(replayFor(a, "defender").events.some((e) => /wall/.test(e.text))).toBe(true);
  });
  it("is stored small, read back whole, and rebuilt from the records when missing, damaged or out of reach", async () => {
    const a = buildReplayArchive(battle()), records = async () => a, nobody = async () => null;
    expect(await saveReplay(store, a)).toBeLessThan(2000);
    expect(await loadReplay(store, a.battleId, nobody)).toEqual({ replay: a, from: "storage" });
    const key = "replays/1/ba/battle-1.json.gz", as = { contentType: "x", cacheControl: "x" };
    await store.put(key, Buffer.from("not a replay"), as);
    expect(await loadReplay(store, a.battleId, records)).toEqual({ replay: a, from: "records" });
    // Another battle's replay under this name is not accepted either.
    const other = new FolderStore(path.join(dir, "2")); await saveReplay(other, buildReplayArchive(battle("battle-2")));
    await store.put(key, (await other.get("replays/1/ba/battle-2.json.gz"))!, as);
    expect((await loadReplay(store, a.battleId, records))?.from).toBe("records");
    const down = { kind: "s3", get: async () => { throw new Error("no answer"); } } as never;
    expect((await loadReplay(down, a.battleId, records))?.from).toBe("records");
    expect((await loadReplay(null, a.battleId, records))?.from).toBe("records");
    expect(await loadReplay(store, "battle-9", nobody)).toBeNull();
    await expect(saveReplay(store, { ...a, chance: 99 })).rejects.toThrow(/not saved: changed/);
    await expect(loadReplay(store, "../x", nobody)).resolves.toBeNull();
  });
});

describe("the replay controls", () => {
  const open = () => openReplay((buildReplayArchive(battle()) as ReplayArchive).events), E = 2200;
  it("plays at every speed, stops at the end, and starts over from there", () => {
    let c = steer(open(), { do: "play" });
    for (const speed of [0.25, 0.5, 1, 2, 4] as const) expect(steer(steer(c, { do: "speed", speed }), { do: "tick", ms: 1000 }).at).toBe(1000 * speed);
    c = steer(c, { do: "tick", ms: 1e9 });
    expect(c).toMatchObject({ at: 12 * E, playing: false });
    expect(steer(c, { do: "play" })).toMatchObject({ at: 0, playing: true });
    expect(steer(open(), { do: "tick", ms: 500 }).at).toBe(0);
  });
  it("steps event by event, seeks within bounds, jumps and restarts", () => {
    let c = steer(open(), { do: "next" });
    expect(currentScene(c)?.seq).toBe(1);
    c = steer(steer(c, { do: "seek", at: 3 * E + 10 }), { do: "previous" });
    expect(currentScene(c)?.seq).toBe(2);
    expect(steer(c, { do: "seek", at: -5 }).at).toBe(0);
    expect(steer(c, { do: "seek", at: 1e9 }).at).toBe(12 * E);
    expect(steer(c, { do: "seek", at: NaN }).at).toBe(0);
    expect(currentScene(steer(c, { do: "goto", seq: 9 }))?.seq).toBe(9);
    expect(steer(c, { do: "goto", seq: 99 }).at).toBe(c.at);
    expect(steer(c, { do: "restart" }).at).toBe(0);
    expect(openReplay([])).toMatchObject({ end: E, scenes: [] });
  });
});
