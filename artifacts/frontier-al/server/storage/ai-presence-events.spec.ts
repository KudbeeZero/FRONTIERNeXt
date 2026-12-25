/**
 * AI-02: the "is this human online?" signal is an allow-list of game-event types (HUMAN_PRESENCE_EVENTS). This spec keeps
 * that list complete: every event type the server writes sits in exactly one of the included / excluded sets, nothing
 * listed is dead, and every writer of ai_action (a type with both a human and AI writers) writes an id that cannot be a
 * human who did not act. No database needed.
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { HUMAN_PRESENCE_EVENTS, HUMAN_PRESENCE_EXCLUDED } from "./ai-engine.js";

const ROOT = fileURLToPath(new URL("../../", import.meta.url)); // artifacts/frontier-al

/** Every file that writes a game event (addEvent / insert into game_events / this.events.push), found by search. */
const WRITERS = [
  "server/storage/db.ts", "server/storage/mem.ts", "server/storage/ai-engine.ts", "server/dev/routes.ts", "server/storage/seeder.ts",
];
/** Matches the search but is not a game event. */
const NOT_GAME_EVENTS: Record<string, string> = {
  "shared/orbitalEngine.ts": "builds cosmetic orbital events (their own table), not game_events rows",
};
const FINDS_A_WRITE = /\baddEvent\(|insert\(\s*(?:gameEvents|gameEventsTable)\s*\)|\bevents\.push\(/;
const WRITE_TYPE = /(?:addEvent\(\s*\{|insert\(\s*(?:gameEvents|gameEventsTable)\s*\)\s*\.values\(\s*\{|\bevents\.push\(\s*\{|:\s*GameEvent\s*=\s*\{)[\s\S]{0,400}?\btype:\s*"([a-z_]+)"/g;
const AI_ACTION_WRITER = /type:\s*"ai_action"\s*,\s*playerId(?::\s*([^,\n]+))?\s*,/g;

const read = (rel: string) => readFileSync(join(ROOT, rel), "utf8");
function sourceFiles(dir: string): string[] {
  return readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((e) => {
    const rel = `${dir}/${e.name}`;
    if (e.isDirectory()) return e.name === "node_modules" ? [] : sourceFiles(rel);
    return /\.tsx?$/.test(e.name) && !/\.(spec|test)\.tsx?$/.test(e.name) ? [rel] : [];
  });
}
const typesWrittenBy = (rel: string) => new Set([...read(rel).matchAll(WRITE_TYPE)].map((m) => m[1]));

const included = new Set<string>(HUMAN_PRESENCE_EVENTS);
const excluded = new Set<string>(Object.keys(HUMAN_PRESENCE_EXCLUDED));

describe("human presence events: the allow-list is complete", () => {
  it("every file that writes game events is known", () => {
    const found = [...sourceFiles("server"), ...sourceFiles("shared")].filter((f) => FINDS_A_WRITE.test(read(f)));
    const unknown = found.filter((f) => !WRITERS.includes(f) && !(f in NOT_GAME_EVENTS));
    expect(unknown, `a new file writes game events: classify its types and add it to WRITERS (${unknown.join(", ")})`).toEqual([]);
    for (const w of WRITERS) expect(found, `${w} no longer writes game events`).toContain(w);
  });

  it("the included and excluded sets do not overlap", () => {
    expect([...included].filter((t) => excluded.has(t))).toEqual([]);
  });

  it("every type the server writes is in exactly one set", () => {
    for (const w of WRITERS) {
      const types = typesWrittenBy(w);
      expect(types.size, `found no event types in ${w}: the scan pattern is stale`).toBeGreaterThan(0);
      for (const t of types) expect(included.has(t) !== excluded.has(t), `event type "${t}" written in ${w} is in neither set (or both)`).toBe(true);
    }
  });

  it("no listed type is dead: each is written somewhere", () => {
    const written = new Set(WRITERS.flatMap((w) => [...typesWrittenBy(w)]));
    for (const t of [...included, ...excluded]) expect(written.has(t), `"${t}" is listed but no writer file writes it`).toBe(true);
  });

  it("the two sets together are exactly the GameEvent types of shared/schema.ts", () => {
    const union = read("shared/schema.ts").match(/interface GameEvent \{[\s\S]*?\btype:\s*((?:"[a-z_]+"\s*\|?\s*)+);/);
    expect(union, "GameEvent.type union not found").not.toBeNull();
    const schemaTypes = [...union![1].matchAll(/"([a-z_]+)"/g)].map((m) => m[1]).sort();
    expect([...included, ...excluded].sort()).toEqual(schemaTypes);
  });

  it("every ai_action writer writes an AI faction's id, \"system\", or (switchCommander only) the acting human's own id", () => {
    const writers = (rel: string) => {
      const src = read(rel);
      return [...src.matchAll(AI_ACTION_WRITER)].map((m) => {
        const before = src.slice(0, m.index);
        const method = [...before.matchAll(/\basync (\w+)\(/g)].pop()?.[1] ?? "(module)";
        return `${method}:${m[1]?.trim() ?? "playerId"}`;
      });
    };
    // Postgres storage: the only ai_action that carries a HUMAN id is switchCommander, the player's own action.
    expect(writers("server/storage/db.ts")).toEqual(["switchCommander:playerId"]);
    // In-memory dev storage: initialize writes "system", switchCommander the player's own id, runAITurn loops over AI players.
    expect(writers("server/storage/mem.ts").sort()).toEqual(["initialize:\"system\"", "runAITurn:player.id", "runAITurn:player.id", "switchCommander:player.id"]);
    const mem = read("server/storage/mem.ts");
    expect(mem.slice(mem.indexOf("async runAITurn("))).toMatch(/player\.aiBehavior/); // `player` there is an AI faction
    expect(writers("server/storage/seeder.ts").length).toBe(1);
    for (const w of writers("server/storage/seeder.ts")) expect(w, "seeder.ts").toMatch(/:"system"$/);
    for (const rel of ["server/storage/ai-engine.ts", "server/dev/routes.ts"]) for (const w of writers(rel)) expect(w, rel).toMatch(/:ai\.id$/);
    // The AI engine really writes its own id (the scan is not vacuous).
    expect(writers("server/storage/ai-engine.ts").length).toBeGreaterThanOrEqual(4);
  });
});
