// The spoken lines: recordings on this computer, in order of importance, never two at once, always with their words shown.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { DEFAULTS, changeSettings, setOff } from "./settings";
import { VoicePlayer, type VoiceLine } from "./voice";
import { lineForEvent, linesForBattleEnd, linesForGuide } from "./voiceCues";

const script = readFileSync(new URL("../../../script/voices/script.txt", import.meta.url), "utf8").split(/\r?\n/).filter((l) => l.includes(" | ")).map((l) => l.split(" | "));
const entries: Record<string, Omit<VoiceLine, "id">> = Object.fromEntries(script.map(([id, character, priority, text]) => [id, { character, name: character, priority: Number(priority), text, file: `${id}.webm`, seconds: 2 }]));
let playing: { file: string; end: () => void }[], talking: boolean[], open: boolean, broken: Set<string>;
const make = (list: typeof entries = entries) => new VoicePlayer({
  list: async () => list, mayPlay: () => open, talking: (on) => talking.push(on),
  play: async (file) => { if (broken.has(file)) return null; let end = () => {}; const ended = new Promise<void>((r) => { end = r; }); playing.push({ file, end }); return { ended, stop: end }; },
});
const tick = () => vi.advanceTimersByTimeAsync(0);
beforeEach(() => { vi.useFakeTimers(); playing = []; talking = []; open = true; broken = new Set(); changeSettings(DEFAULTS); });
afterEach(() => vi.useRealTimers());

describe("the commander's voice", () => {
  it("plays a recording, shows its words, and lets the music come back", async () => {
    const v = make(); v.say("battle.held.001"); await tick();
    expect(playing.map((p) => p.file)).toEqual(["battle.held.001.webm"]); expect(v.now?.text).toBe("Our defence held."); expect(talking).toEqual([true]);
    playing[0].end(); await tick(); expect(v.now).toBeNull(); expect(talking.at(-1)).toBe(false);
  });
  it("says nothing when it is off, muted, resting, not recorded or the file is missing", async () => {
    const v = make(); setOff("voice", true); v.say("battle.held.001"); await tick(); setOff("voice", false); changeSettings({ muted: true }); v.say("battle.held.001"); await tick(); changeSettings({ muted: false });
    open = false; v.say("battle.held.001"); await tick(); open = true; make({}).say("battle.held.001"); await tick(); expect(playing).toEqual([]);
    broken.add("battle.held.001.webm"); v.say("battle.held.001"); await tick(); expect([v.now, talking.at(-1)]).toEqual([null, false]);
    v.say("battle.defeat.001"); await tick(); expect(playing.length).toBe(1);
  });
  it("lets a warning interrupt, keeps dialogue whole and drops small talk", async () => {
    const v = make(); v.say("onboarding.base.001"); await tick(); v.say("environment.desert"); v.say("construction.mine.complete"); await tick(); expect(playing.length).toBe(1);
    v.say("battle.incoming"); await tick(); expect(v.now?.id).toMatch(/^battle\.incoming\./); playing[1].end(); await tick(); expect(v.now).toBeNull();
  });
  it("waits for its turn, but not for ever", async () => {
    const v = make(); v.say("onboarding.base.001"); await tick(); v.say("battle.held.001"); playing[0].end(); await tick(); expect(v.now?.id).toBe("battle.held.001");
    v.say("campaign.chapter.complete.001"); await vi.advanceTimersByTimeAsync(20_000); playing[1].end(); await tick(); expect(v.now).toBeNull();
  });
  it("varies its words and does not repeat an announcement at once", async () => {
    const v = make(); v.say("battle.held"); await tick(); const first = v.now!.id; playing[0].end(); await tick();
    v.say("battle.held"); await tick(); expect(playing.length).toBe(1);
    await vi.advanceTimersByTimeAsync(60_000); v.say("battle.held"); await tick(); expect(v.now!.id).not.toBe(first);
  });
  it("speaks a passage in order; skipping goes on, stopping ends it, and it can be heard again", async () => {
    const v = make(); v.passage(["commander.call.001", "commander.need.001", "commander.standby.001"]); await tick(); v.skip(); await tick(); expect(v.now?.id).toBe("commander.need.001");
    v.stop(); await tick(); expect(v.now).toBeNull(); expect(playing.length).toBe(2);
    v.again(); await tick(); expect(v.now?.id).toBe("commander.need.001");
  });
  it("a new passage replaces the old one", async () => { const v = make(); v.passage(["commander.call.001", "commander.need.001"]); await tick(); v.passage(["commander.name.001"]); await tick(); expect(v.now?.id).toBe("commander.name.001"); playing.at(-1)!.end(); await tick(); expect(v.now).toBeNull(); });
});
describe("which line belongs to what happened", () => {
  const real = (id: string | null) => expect(script.some(([x]) => x === id || x.startsWith(`${id}.`)), String(id)).toBe(true);
  it("has a written line for every event it names", () => {
    for (const b of ["headquarters", "mine", "farm", "power_plant", "warehouse", "research_facility"]) for (const l of [1, 2]) real(lineForEvent(`built:p1:${b}:${l}`));
    for (const e of ["raid:1", "full:p1:3", "trade:1", "officer:1:2", "regroup:1", "chapter:Self-Sufficiency", "chapter:Expansion", "chapter:Something new"]) real(lineForEvent(e));
    expect(lineForEvent("built:p1:mine:1")).toBe("construction.mine.complete"); expect(lineForEvent("chapter:Expansion")).toBe("campaign.expansion.done"); expect(lineForEvent("end:1")).toBeNull();
    for (const s of ["explore", "claim", "base", "resources", "headquarters", "mine", "collect", "commander", "battle", "market", "next"] as const) for (const l of linesForGuide(s)) real(l);
    for (const side of ["attack", "defend"] as const) for (const won of [true, false]) real(linesForBattleEnd(side, won));
  });
});
