import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { hashSeed } from "../../engine/battle/random";
import { resolveBattleFromPowers } from "../../engine/battle/resolve";
import { fight, printOf, seenBy, start, verify, type Launch, type Order } from "./engine";

const launch = (id: string, attackerPower: number, defenderPower: number, more: Partial<Launch> = {}): Launch => ({ id, seed: hashSeed(id, 1), attackerPower, defenderPower, troops: 8, works: [{ type: "turret", level: 2 }, { type: "shield_gen", level: 1 }], radar: false, ...more });
describe("Battle Engine V2, an experiment", () => {
  it("gives the same battle every time, and can go on from any checkpoint", () => {
    const l = launch("a", 90, 80), r = fight(l); expect(fight(l)).toEqual(r);
    for (const c of r.checkpoints) if (!c.state.over) expect(fight(l, [], JSON.parse(JSON.stringify(c.state))).end).toEqual(r.end);
  });
  it("finds a changed record", () => {
    const r = fight(launch("a", 90, 80)); expect(verify(r)).toBeNull();
    const c = structuredClone(r); c.checkpoints[1].state.shield += 1; expect(verify(c)).toMatch(/tick 20/);
    const e = structuredClone(r); e.events[3].n.percent = 99; expect(verify(e)).toMatch(/events/); expect(verify({ ...r, rules: "x" })).toMatch(/rules/);
  });
  it("draws the same fortune as the present engine", () => { for (let i = 0; i < 300; i++) { const l = launch(`f${i}`, 100, 100); expect(start(l).fortune).toBe(resolveBattleFromPowers(100, 100, l.seed).randFactor); } });
  it("agrees with the present engine wherever the strengths are not almost equal", () => {
    let same = 0, all = 0, apart = 0;
    for (let i = 0; i < 1200; i++) { const a = 20 + (i * 37) % 180, d = 20 + (i * 53) % 180, l = launch(`g${i}`, a, d), old = resolveBattleFromPowers(a, d, l.seed), now = fight(l); all++; if (now.end.over === old.outcome) same++; else apart = Math.max(apart, Math.abs(old.attackerPower - d) / d); }
    console.log(`agreement ${same}/${all}, largest gap where they differ ${(apart * 100).toFixed(1)}%`);
    expect(same / all).toBeGreaterThan(0.97); expect(apart).toBeLessThan(0.1);
  });
  it("lets an order change the course, but only from its tick on", () => {
    const l = launch("o", 90, 80), order: Order[] = [{ tick: 16, side: "attacker", do: "retreat" }], r = fight(l, order), free = fight(l);
    expect(r.end.over).toBe("defender_wins"); expect(r.end.tick).toBe(16); expect(printOf(r.events.filter((e) => e.tick < 16))).toBe(printOf(free.events.filter((e) => e.tick < 16)));
  });
  it("tells each side only what it may know", () => {
    const r = fight(launch("s", 90, 80), [{ tick: 12, side: "attacker", do: "focus_works" }]);
    expect(seenBy(r, "defender").some((e) => ["wing_launched", "conditions", "scouted", "order"].includes(e.kind))).toBe(false); expect(seenBy(r, "attacker").some((e) => e.kind === "order")).toBe(true);
    expect(seenBy(r, "spectator").every((e) => !Object.keys(e.n).length)).toBe(true);
  });
  it("always ends, with whole numbers and nothing below zero", () => {
    for (let i = 0; i < 400; i++) { const r = fight(launch(`z${i}`, (i * 7919) % 3000 / 7, (i * 104729) % 3000 / 7, { troops: 1 + (i % 60) })); expect(r.end.over).not.toBeNull(); expect(r.end.tick).toBeLessThanOrEqual(120); for (const { state: s } of r.checkpoints) expect([s.shield, s.armor, ...s.wings.map((w) => w.strength), ...s.works.map((w) => w.armor)].every((x) => Number.isInteger(x) && x >= 0)).toBe(true); }
    for (const bad of [{ attackerPower: NaN }, { defenderPower: -1 }, { troops: 0 }, { troops: 1.5 }]) expect(() => start({ ...launch("b", 1, 1), ...bad })).toThrow();
  });
  it("costs little", () => { const t = performance.now(); let bytes = 0, n = 0; for (let i = 0; i < 300; i++) { const r = fight(launch(`c${i}`, 90 + (i % 20), 95)); bytes += JSON.stringify(r.events).length; n += r.events.length; } const ms = (performance.now() - t) / 300; console.log(`${ms.toFixed(2)} ms, ${Math.round(n / 300)} events, ${Math.round(bytes / 300 / 1024)} KB a battle`); expect(ms).toBeLessThan(50); });
  it("is used by nothing in the game", () => {
    const app = path.resolve(import.meta.dirname, "../../.."), found: string[] = [];
    for (const d of ["server", "client/src", "shared", "script"]) for (const f of readdirSync(path.join(app, d), { recursive: true, encoding: "utf8" })) if (/\.tsx?$/.test(f) && !f.replaceAll("\\", "/").startsWith("research/") && /research\/battleV2|battleV2\/engine/.test(readFileSync(path.join(app, d, f), "utf8"))) found.push(f);
    expect(found).toEqual([]);
  });
});
