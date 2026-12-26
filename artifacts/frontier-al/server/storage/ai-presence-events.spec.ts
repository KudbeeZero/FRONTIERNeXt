/**
 * AI-02: the "is this human online?" signal is an allow-list of game-event types (HUMAN_PRESENCE_EVENTS). This spec keeps
 * that list complete: every event type the server writes sits in exactly one of the included / excluded sets, nothing
 * listed is dead, and every writer of ai_action (a type with both a human and AI writers) writes an id that cannot be a
 * human who did not act. No database needed.
 *
 * It reads source. Each write call's own object literal is parsed (type and playerId in any key order), so a writer cannot
 * hide by reordering keys; a write call with no literal type fails the test instead of borrowing a neighbour's.
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { HUMAN_PRESENCE_EVENTS, HUMAN_PRESENCE_EXCLUDED } from "./ai-engine.js";

const ROOT = fileURLToPath(new URL("../../", import.meta.url)); // artifacts/frontier-al

/** Every file that writes a game event (addEvent / insert into game_events / events.push), found by search. */
const WRITERS = [
  "server/storage/db.ts", "server/storage/mem.ts", "server/storage/ai-engine.ts", "server/dev/routes.ts", "server/storage/seeder.ts",
];
/** Matches the search but is not a game event. */
const NOT_GAME_EVENTS: Record<string, string> = {
  "server/continuumLab/observedTerritory.ts": "the developer observer's own list of what it saw, in memory only",
  "shared/orbitalEngine.ts": "builds cosmetic orbital events (their own table), not game_events rows",
};

/** A write call, up to (not including) the "{" of the event object. Covers addEvent, insert(...).values([{), x.push({ for any
 *  array named *events / *Events, and a GameEvent-typed literal. */
const WRITE_START = /(?:\baddEvent\(\s*|insert\(\s*(?:\w+\.)?(?:gameEvents|gameEventsTable)\s*\)\s*\.values\(\s*(?:\[\s*)?|[eE]vents\.push\(\s*|:\s*GameEvent\s*=\s*)(?=\{)/g;
const FINDS_A_WRITE = /\baddEvent\(|insert\(\s*(?:\w+\.)?(?:gameEvents|gameEventsTable)\s*\)|[eE]vents\.push\(/;

/** The object literal that starts at src[open] === "{", skipping strings, templates and comments. */
export function objectLiteral(src: string, open: number): string {
  let depth = 0;
  let quote: string | null = null;
  for (let i = open; i < src.length; i++) {
    const c = src[i];
    if (quote) {
      if (c === "\\") i++;
      else if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'" || c === "`") { quote = c; continue; }
    if (c === "/" && src[i + 1] === "/") { const nl = src.indexOf("\n", i); if (nl < 0) break; i = nl; continue; }
    if (c === "/" && src[i + 1] === "*") { const end = src.indexOf("*/", i + 2); if (end < 0) break; i = end + 1; continue; }
    if (c === "{") depth++;
    else if (c === "}" && --depth === 0) return src.slice(open, i + 1);
  }
  return src.slice(open);
}

export interface EventWrite { index: number; line: number; type: string | null; playerId: string | null }
export function parseWrites(src: string): EventWrite[] {
  return [...src.matchAll(WRITE_START)].map((m) => {
    const open = m.index + m[0].length;
    const body = objectLiteral(src, open);
    const player = body.match(/\bplayerId(?!\w)(?::\s*([^\s,}][^,\n}]*))?/);
    return {
      index: m.index,
      line: src.slice(0, m.index).split("\n").length,
      type: body.match(/\btype:\s*"([a-z_]+)"/)?.[1] ?? null,
      playerId: player ? (player[1]?.trim() ?? "playerId") : null,
    };
  });
}
/** The class member (two-space indent) a source index sits in, or "(module)". */
export function enclosingMethod(src: string, index: number): string {
  return [...src.slice(0, index).matchAll(/^ {2}(?:(?:private|public|protected|static) )*(?:async )?(\w+)\(/gm)].pop()?.[1] ?? "(module)";
}

const read = (rel: string) => readFileSync(join(ROOT, rel), "utf8").replace(/\r\n/g, "\n");
function sourceFiles(dir: string): string[] {
  return readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((e) => {
    const rel = `${dir}/${e.name}`;
    if (e.isDirectory()) return e.name === "node_modules" ? [] : sourceFiles(rel);
    return /\.tsx?$/.test(e.name) && !/\.(spec|test)\.tsx?$/.test(e.name) ? [rel] : [];
  });
}
/** The write calls in a file. The one exemption: addEvent's own insert takes its type from the caller (every caller is a write call here). */
const writesIn = (rel: string) => {
  const src = read(rel);
  return parseWrites(src).filter((w) => !(w.type === null && enclosingMethod(src, w.index) === "addEvent"));
};

const included = new Set<string>(HUMAN_PRESENCE_EVENTS);
const excluded = new Set<string>(Object.keys(HUMAN_PRESENCE_EXCLUDED));

describe("the scanner itself", () => {
  it("reads type and playerId from the event's own braces, in any key order", () => {
    const src = `x.addEvent({ id, parcelId: p.id, type: "ai_action", description: \`a } b\`, playerId: target.ownerId });\n`
      + `const newEvents = []; newEvents.push({ playerId, type: "mine" });\n`
      + `await db.insert(gameEventsTable).values({ type: "build", /* } */ playerId: "system" });\n`
      + `const e: GameEvent = { type: "purchase", playerId: buyer.id };`;
    expect(parseWrites(src).map((w) => [w.type, w.playerId])).toEqual([
      ["ai_action", "target.ownerId"], ["mine", "playerId"], ["build", "\"system\""], ["purchase", "buyer.id"],
    ]);
  });
  it("reports a write call with no literal type instead of borrowing the next event's", () => {
    const src = `ops.addEvent({ id, type: someVariable, playerId: p.id });\nops.addEvent({ type: "mine", playerId: p.id });`;
    expect(parseWrites(src).map((w) => w.type)).toEqual([null, "mine"]);
  });
});

describe("human presence events: the allow-list is complete", () => {
  it("every file that writes game events is known", () => {
    const found = [...sourceFiles("server"), ...sourceFiles("shared")].filter((f) => FINDS_A_WRITE.test(read(f)));
    const unknown = found.filter((f) => !WRITERS.includes(f) && !(f in NOT_GAME_EVENTS));
    expect(unknown, `a new file writes game events: classify its types and add it to WRITERS (${unknown.join(", ")})`).toEqual([]);
    for (const w of WRITERS) expect(found, `${w} no longer writes game events`).toContain(w);
  });

  it("every write call names its type as a literal", () => {
    for (const w of WRITERS) {
      const writes = writesIn(w);
      expect(writes.length, `found no event writes in ${w}: the scan pattern is stale`).toBeGreaterThan(0);
      expect(writes.filter((x) => x.type === null).map((x) => `${w}:${x.line}`), "event written without a literal type").toEqual([]);
    }
  });

  it("the included and excluded sets do not overlap", () => {
    expect([...included].filter((t) => excluded.has(t))).toEqual([]);
  });

  it("every type the server writes is in exactly one set", () => {
    for (const w of WRITERS) {
      for (const t of new Set(writesIn(w).map((x) => x.type).filter((x): x is string => x !== null))) {
        expect(included.has(t) !== excluded.has(t), `event type "${t}" written in ${w} is in neither set (or both)`).toBe(true);
      }
    }
  });

  it("no listed type is dead: each is written somewhere", () => {
    const written = new Set(WRITERS.flatMap((w) => writesIn(w).map((x) => x.type)));
    for (const t of [...included, ...excluded]) expect(written.has(t), `"${t}" is listed but no writer file writes it`).toBe(true);
  });

  it("the two sets together are exactly the GameEvent types of shared/schema.ts", () => {
    const union = read("shared/schema.ts").match(/interface GameEvent \{[\s\S]*?\btype:\s*("[a-z_]+"(?:\s*\|\s*"[a-z_]+")*)\s*;/);
    expect(union, "GameEvent.type union not found").not.toBeNull();
    const schemaTypes = [...union![1].matchAll(/"([a-z_]+)"/g)].map((m) => m[1]).sort();
    expect([...included, ...excluded].sort()).toEqual(schemaTypes);
  });

  it("every ai_action writer writes an AI faction's id, \"system\", or (switchCommander only) the acting human's own id", () => {
    const writers = (rel: string) => {
      const src = read(rel);
      const aiActions = parseWrites(src).filter((w) => w.type === "ai_action");
      // Every "ai_action" type literal in the file belongs to a write call this scan understood (no hidden writer).
      expect(aiActions.length, `${rel}: a type: "ai_action" literal is outside every write call the scan found`).toBe((src.match(/\btype:\s*"ai_action"/g) ?? []).length);
      return aiActions.map((w) => `${enclosingMethod(src, w.index)}:${w.playerId}`);
    };
    // Postgres storage: the only ai_action that carries a HUMAN id is switchCommander, the player's own action.
    expect(writers("server/storage/db.ts")).toEqual(["switchCommander:playerId"]);
    // In-memory dev storage: initialize writes "system", switchCommander the player's own id, runAITurn loops over AI factions.
    expect(writers("server/storage/mem.ts").sort()).toEqual(["initialize:\"system\"", "runAITurn:player.id", "runAITurn:player.id", "switchCommander:player.id"]);
    const mem = read("server/storage/mem.ts");
    const start = mem.search(/^ {2}async runAITurn\(/m);
    const rest = mem.slice(start + 1);
    const next = rest.search(/^ {2}(?:(?:private|public|protected|static) )*(?:async )?\w+\(/m);
    const aiLoop = mem.slice(start, next < 0 ? undefined : start + 1 + next);
    expect(aiLoop, "mem.ts runAITurn must iterate AI factions: `player` there is an AI").toMatch(/player\.aiBehavior/);
    expect(parseWrites(aiLoop).filter((w) => w.type === "ai_action").length, "both mem.ts runAITurn writers sit inside that method").toBe(2);
    expect(writers("server/storage/seeder.ts")).toEqual(["(module):\"system\""]);
    for (const rel of ["server/storage/ai-engine.ts", "server/dev/routes.ts"]) for (const w of writers(rel)) expect(w, rel).toMatch(/:ai\.id$/);
    // The AI engine really writes its own id (the scan is not vacuous).
    expect(writers("server/storage/ai-engine.ts").length).toBeGreaterThanOrEqual(4);
  });
});
