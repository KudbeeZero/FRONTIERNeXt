// The tool that records voices costs credits, so what it refuses matters more than what it does.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
// @ts-expect-error a plain script without types
import * as tool from "../../../script/voices/lib.mjs";
const read = (f: string) => readFileSync(new URL(`../../../script/voices/${f}`, import.meta.url), "utf8");
const cast = JSON.parse(read("characters.json")), lines = tool.parseScript(read("script.txt")) as { id: string; character: string; text: string }[];
const ready = { ...cast, characters: Object.fromEntries(Object.entries(cast.characters as Record<string, object>).map(([k, v]) => [k, { ...v, approved: true }])) };
const two = lines.slice(0, 2), done = (l: (typeof lines)[0], c = ready) => ({ id: l.id, status: "done", hash: tool.hashOf(l, c) });

describe("the voice script", () => {
  it("gives every line a known speaker, and every speaker a sample line of their own", () => {
    expect(lines.length).toBeGreaterThan(240);
    for (const l of lines) { expect(cast.characters[l.character], l.id).toBeTruthy(); expect(l.text.length, l.id).toBeLessThan(200); }
    for (const [id, c] of Object.entries(cast.characters as Record<string, { sample: string; candidates: string[]; voice: string }>)) { expect(lines.find((l) => l.id === c.sample)?.character, id).toBe(id); expect(c.candidates).toContain(c.voice); }
  });
  it("promises no numbers, and refuses a script with one id twice", () => {
    for (const l of lines) expect(l.text, l.id).not.toMatch(/\d|%/);
    expect(() => tool.parseScript("a.b | narrator | 1 | One\na.b | narrator | 1 | Two")).toThrow(/twice/);
  });
});
describe("what the voice tool refuses", () => {
  it("never records in a build, a test, CI or production", () => {
    for (const env of [{ CI: "1" }, { VITEST: "true" }, { NODE_ENV: "production" }, { npm_lifecycle_event: "build" }]) expect(tool.refuseWhere(env), JSON.stringify(env)).toBeTruthy();
    expect(tool.refuseWhere({})).toBeNull();
  });
  it("needs an approved voice, an approved cost, enough credits and a known past", () => {
    const { credits } = tool.cost(two, ready);
    expect(tool.refuseBatch(two, { ...ready, characters: { ...ready.characters, narrator: { ...ready.characters.narrator, approved: false } } }, { approve: credits })).toMatch(/approved/);
    expect(tool.refuseBatch(two, ready, {})).toMatch(/--approve/);
    expect(tool.refuseBatch(two, ready, { approve: credits, left: credits - 1 })).toMatch(/left/);
    expect(tool.refuseBatch(lines, ready, { approve: 1e6 })).toMatch(/limit/);
    expect(tool.refuseBatch(two, ready, { approve: credits, history: [{ id: "x.y", status: "started" }] })).toMatch(/not known/);
    expect(tool.refuseBatch(two, ready, { approve: credits, left: credits })).toBeNull();
  });
  it("does not record the same line twice, but does when its words or voice change", () => {
    const history = two.map((l) => done(l)); expect(tool.missing(two, ready, history, () => true)).toEqual([]);
    expect(tool.missing(two, ready, history, () => false).length).toBe(2);
    expect(tool.missing([{ ...two[0], text: "New words." }, two[1]], ready, history, () => true).map((l: { id: string }) => l.id)).toEqual([two[0].id]);
    expect(tool.missing(two, ready, [{ id: two[0].id, status: "started" }, done(two[1])], () => true)).toEqual([]);
  });
  it("asks once for each line, stops at the first problem and remembers a lost answer", async () => {
    const log: { id: string; status: string }[] = [], send = vi.fn().mockRejectedValue(new Error("cut off"));
    expect((await tool.record(two, ready, { send, save: vi.fn(), note: (h: never) => log.push(h) })).stopped).toMatch(/may have been charged/);
    expect(send).toHaveBeenCalledTimes(1); expect(tool.uncertain(log)).toEqual([two[0].id]);
    const refused: { id: string; status: string }[] = []; await tool.record(two, ready, { send: async () => ({ ok: false, why: "401" }), save: vi.fn(), note: (h: never) => refused.push(h) }); expect(tool.uncertain(refused)).toEqual([]);
  });
});
it("keeps the service out of the game: no page or server start mentions the tool", () => {
  for (const f of ["App.tsx", "audio/voice.ts", "audio/engine.ts"]) expect(readFileSync(new URL(`../${f}`, import.meta.url), "utf8")).not.toMatch(/elevenlabs|xi-api-key/i);
});
it("brings recordings to another copy of the game from a folder, without a key or the service", () => {
  const root = mkdtempSync(join(tmpdir(), "voices-"));
  try {
    const from = join(root, "from"), out = join(root, "out"), log = join(root, "history.jsonl");
    const put = (f: string, text: string) => { mkdirSync(join(from, f, ".."), { recursive: true }); writeFileSync(join(from, f), text); };
    put("voices/voices.json", "{}"); put("voices/previews/a.mp3", "a"); put("voices/narrator/x.webm", "x"); put("voices/.env", "ELEVENLABS_API_KEY=nope"); put("generation-history.jsonl", '{"id":"x","status":"done"}\n');
    writeFileSync(log, '{"id":"y","status":"done"}\n');
    expect(tool.bring(from, out, log)).toEqual({ files: 3, history: 1 });
    expect([existsSync(join(out, "narrator/x.webm")), existsSync(join(out, "previews/a.mp3")), existsSync(join(out, ".env"))]).toEqual([true, true, false]);
    expect(readFileSync(log, "utf8").trim().split("\n")).toHaveLength(2);
    expect(tool.bring(from, out, log)).toEqual({ files: 3, history: 0 }); // again changes nothing
    expect(() => tool.bring(join(root, "nothing"), out, log)).toThrow(/no voices/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
