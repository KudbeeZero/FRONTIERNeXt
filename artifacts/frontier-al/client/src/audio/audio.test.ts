import { existsSync, readFileSync, statSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULTS, PRESETS, categoryGain, masterGain, parseSettings, presetOf } from "./settings";
import { bedFor, cueFor, sceneOf, warLevel, type SoundFacts } from "./scenes";
import type { AudioEngine, Entry } from "./engine";

const FOLDER = new URL("../../public/audio/", import.meta.url);
const manifest = JSON.parse(readFileSync(new URL("audio-manifest.json", FOLDER), "utf8")) as { entries: Entry[] };

describe("sound settings", () => {
  it("replaces missing and damaged values, and keeps the good ones", () => {
    expect(parseSettings(null)).toEqual(DEFAULTS);
    expect(parseSettings("{oops")).toEqual(DEFAULTS);
    const s = parseSettings(JSON.stringify({ levels: { master: 7, music: "loud", battle: 0.2 }, muted: true, off: { music: true } }));
    expect(s.levels).toEqual({ ...DEFAULTS.levels, master: 1, battle: 0.2 });
    expect([s.muted, s.off.music, s.off.battle, s.muteUnfocused]).toEqual([true, true, false, true]);
  });
  it("mutes one group or everything, and knows which preset is on", () => {
    expect(categoryGain({ ...DEFAULTS, off: { ...DEFAULTS.off, music: true } }, "music")).toBe(0);
    expect(masterGain({ ...DEFAULTS, muted: true })).toBe(0);
    expect(presetOf(DEFAULTS)).toBe("balanced");
    expect(presetOf({ ...DEFAULTS, levels: { ...DEFAULTS.levels, music: 0.1 } })).toBeNull();
    expect(PRESETS.ambient.off).toMatchObject({ music: true, ambience: false, interface: false, battle: false });
    // One control for every sound effect, on top of the finer ones.
    const half = { ...DEFAULTS, levels: { ...DEFAULTS.levels, effects: 0.5 } };
    for (const c of ["ambience", "interface", "battle"] as const) expect(categoryGain(half, c)).toBeCloseTo(categoryGain(DEFAULTS, c) * 0.25);
    expect(categoryGain(half, "music")).toBe(categoryGain(DEFAULTS, "music"));
    expect(categoryGain({ ...DEFAULTS, off: { ...DEFAULTS.off, effects: true } }, "battle")).toBe(0);
  });
});

describe("what plays where", () => {
  const id = (f: SoundFacts) => sceneOf(f).id;
  it("keeps one piece for the rooms of the headquarters and has its own for the Academy and the Armory", () => {
    expect(["overview", "officers", "doctrine"].map((place) => id({ place }))).toEqual(["headquarters", "headquarters", "headquarters"]);
    expect([id({ place: "academy" }), id({ place: "armory" }), id({ place: "trade" }), id({ place: "leaderboard" })]).toEqual(["academy", "armory", "market", "planet"]);
  });
  it("rises from peace to a battle on screen, and falls quiet when it is decided", () => {
    expect([{}, { place: "war-table" }, { threat: true }, { battle: { side: "attack", over: false } }, { battle: { side: "attack", over: true } }].map((f) => warLevel(f as SoundFacts))).toEqual([0, 1, 2, 3, 4]);
    expect(sceneOf({ battle: { side: "defend", over: false } }).tracks[0]).toBe("hold-the-line");
    expect(sceneOf({ battle: { side: "attack", over: true } }).tracks).toEqual([]);
  });
  it("does not change the music for the biome or the height, only the surroundings", () => {
    const far = sceneOf({ level: "planet" }), near = sceneOf({ level: "settlement", biome: "tundra" });
    expect(near.tracks).toEqual(far.tracks);
    expect([far.bed, near.bed, bedFor("region", "volcanic"), bedFor("region", "forest"), bedFor("region", null)]).toEqual(["space", "tundra", "heat", "plains", "space"]);
  });
  it("lets the introduction come before anything else on screen", () => {
    expect(id({ ceremony: "doctrine", doctrine: "reaper", threat: true })).toBe("oath-reaper");
    expect(sceneOf({ ceremony: "doctrine", doctrine: "reaper" }).aligned).toBe(true);
    expect(id({ opening: true, choosing: true })).toBe("opening");
    // Leaving the opening goes on with the piece that is playing.
    expect(sceneOf({ choosing: true }).tracks).toContain(sceneOf({ opening: true }).tracks[0]);
  });
  it("has one sound for several events at once, the most pressing", () => {
    expect(cueFor([{ id: "built:a" }, { id: "raid:b" }, { id: "end:c" }])).toEqual({ cue: "threat", id: "raid:b" });
    expect(cueFor([{ id: "sent:a" }])).toBeNull();
  });
});

import { beatCue } from "./director";
it("gives a sound to the four strong beats of a battle and to no other", () => {
  expect(["launch", "impact", "swing", "resolve", "muster", "transit", "clash", "nope"].map(beatCue)).toEqual(["launch", "impact", "swing", "resolve", null, null, null, null]);
});

describe("the sound files", () => {
  const ids = new Set(manifest.entries.map((e) => e.id));
  it("are all there, and none is empty", () => {
    for (const e of manifest.entries) { const f = new URL(e.file, FOLDER); expect(existsSync(f), e.file).toBe(true); expect(statSync(f).size, e.file).toBe(e.bytes); }
  });
  it("cover every scene of the game", () => {
    const facts: SoundFacts[] = [{ opening: true }, { choosing: true }, { ceremony: "meeting" }, { base: true }, { threat: true }, { battle: { side: "attack", over: false } }, { battle: { side: "defend", over: false } }, { battle: { side: "attack", over: true } },
      ...(["sentinel", "phantom", "reaper", "architect", "diplomat"] as const).map((doctrine) => ({ ceremony: "doctrine" as const, doctrine })),
      ...["overview", "academy", "armory", "trade", "war-room", "inventory"].map((place) => ({ place })),
      ...["tundra", "water", "desert", "plains"].map((biome) => ({ level: "region" as const, biome }))];
    for (const f of facts) { const s = sceneOf(f); for (const t of [...s.tracks, ...(s.bed ? [s.bed] : [])]) expect(ids.has(t), `${s.id}: ${t}`).toBe(true); }
    for (const t of ["rise-of-a-civilization", "what-remains", "beyond-the-horizon"]) expect(ids.has(t)).toBe(true);
  });
  it("say when the next piece may come in, before their own end", () => { for (const e of manifest.entries.filter((x) => x.kind !== "effects")) expect(e.out, e.id).toBeLessThan(e.seconds); });
  it("never come near clipping", () => { for (const e of manifest.entries) expect(e.peakDb, e.id).toBeLessThan(-0.5); });
});

// ── The player itself, against stand-ins for the browser's audio ─────────────────────────────────────────────────
class Param { value = 0; cancelScheduledValues() {} setValueAtTime(v: number) { this.value = v; } linearRampToValueAtTime(v: number) { this.value = v; } }
class Node { gain = new Param(); connect(n: unknown) { return n; } disconnect() {} }
let media: FakeMedia[], started: string[], broken: Set<string>, focused: boolean, on: Map<string, () => void>;
class FakeMedia {
  currentTime = 0; paused = true; preload = ""; private l = new Map<string, () => void>();
  constructor(public src: string) { media.push(this); if ([...broken].some((b) => src.includes(b))) setTimeout(() => this.l.get("error")?.(), 0); }
  addEventListener(n: string, f: () => void) { this.l.set(n, f); }
  fire(n: string) { this.l.get(n)?.(); }
  play() { this.paused = false; return Promise.resolve(); }
  pause() { this.paused = true; }
  removeAttribute() { this.src = ""; } load() {}
}
class FakeContext {
  currentTime = 0; destination = {}; state = "running";
  createGain() { return new Node(); } createMediaElementSource() { return new Node(); }
  createBufferSource() { return { buffer: null as unknown as string, connect(n: unknown) { return n; }, onended: null, start() { started.push(String(this.buffer)); } }; }
  decodeAudioData(d: string) { return Promise.resolve(d); }
  resume() { this.state = "running"; return Promise.resolve(); } suspend() { this.state = "suspended"; return Promise.resolve(); }
}
const sounding = () => media.filter((m) => m.src && !m.paused).map((m) => m.src.split("/").pop()!.replace(".webm", ""));

describe("the player of sounds", () => {
  let engine: AudioEngine, settings: typeof import("./settings");
  beforeEach(async () => {
    vi.resetModules(); vi.useFakeTimers(); media = []; started = []; broken = new Set(); focused = true; on = new Map();
    const store = new Map<string, string>();
    vi.stubGlobal("window", { AudioContext: FakeContext, addEventListener: (n: string, f: () => void) => on.set(n, f), removeEventListener() {}, localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) } });
    vi.stubGlobal("document", { hidden: false, hasFocus: () => focused, addEventListener() {} });
    vi.stubGlobal("Audio", FakeMedia); vi.stubGlobal("BroadcastChannel", undefined);
    vi.stubGlobal("fetch", (url: string) => Promise.resolve({ ok: true, json: () => Promise.resolve(manifest), arrayBuffer: () => Promise.resolve(url.split("/").pop()) }));
    settings = await import("./settings"); engine = new (await import("./engine")).AudioEngine();
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
  const go = async (f: SoundFacts, ms = 5000) => { engine.enterScene(sceneOf(f)); await vi.advanceTimersByTimeAsync(ms); };

  it("is silent and loads nothing until the player does something", async () => {
    await go({ place: "overview" }); engine.cue("select"); await vi.advanceTimersByTimeAsync(1000);
    expect([media.length, started.length]).toEqual([0, 0]);
    await engine.unlock(); await vi.advanceTimersByTimeAsync(0);
    expect(sounding()).toEqual(["the-commanders-oath", "headquarters"]);
  });
  it("keeps the piece going between rooms that share it, and never leaves two playing", async () => {
    await engine.unlock(); await go({ place: "overview" }); const first = media.find((m) => m.src.includes("oath"))!; first.currentTime = 30;
    await go({ place: "officers" }); expect(media.filter((m) => m.src.includes("oath"))).toEqual([first]);
    await go({ place: "armory" }); expect(sounding().sort()).toEqual(["forged-in-steel", "workshop"]);
    await go({ place: "overview" }); const again = media.filter((m) => m.src.includes("oath")).at(-1)!;
    expect(again.currentTime).toBe(30); // continued, not started over
  });
  it("only counts where a quick walk through the menus ends", async () => {
    await engine.unlock(); await go({}); const before = media.length;
    for (const place of ["overview", "academy", "armory", "trade", "war-room"]) await go({ place }, 60);
    await vi.advanceTimersByTimeAsync(5000);
    expect(media.slice(before).map((m) => m.src).filter((s) => s).length).toBe(2);
    expect(sounding()).toEqual(expect.arrayContaining(["gathering-storm", "headquarters"]));
  });
  it("never lets two pieces in different keys sound together: one goes, a breath, the next comes", async () => {
    await engine.unlock(); await go({ place: "overview" });
    engine.enterScene(sceneOf({ place: "armory" })); await vi.advanceTimersByTimeAsync(350 + 300);
    expect(sounding()).toContain("the-commanders-oath"); expect(sounding()).not.toContain("forged-in-steel");
    await vi.advanceTimersByTimeAsync(2500); expect(sounding()).toContain("forged-in-steel"); expect(sounding()).not.toContain("the-commanders-oath");
    // Turning back during the breath leaves nothing behind.
    engine.enterScene(sceneOf({ place: "academy" })); await vi.advanceTimersByTimeAsync(500); await go({ place: "trade" });
    expect(sounding().sort()).toEqual(["settlement", "the-living-economy"]);
  });
  it("changes doctrines in the middle of the phrase", async () => {
    await engine.unlock(); await go({ ceremony: "doctrine", doctrine: "sentinel" }); media.find((m) => m.src.includes("sentinel"))!.currentTime = 17;
    await go({ ceremony: "doctrine", doctrine: "phantom" });
    expect(media.find((m) => m.src.includes("phantom"))!.currentTime).toBe(17);
  });
  it("rests before the next piece of the planet, and goes straight on in a battle", async () => {
    await engine.unlock(); await go({});
    const a = media.find((m) => m.src.includes("beneath"))!; a.currentTime = 999; a.fire("timeupdate"); a.fire("ended"); await vi.advanceTimersByTimeAsync(10_000);
    expect(engine.status().music).toBeNull(); await vi.advanceTimersByTimeAsync(60_000); expect(engine.status().music).toBe("the-quiet-distance");
    await go({ battle: { side: "attack", over: false } }); const b = media.find((m) => m.src.includes("worlds"))!; b.currentTime = 999; b.fire("timeupdate"); await vi.advanceTimersByTimeAsync(20);
    expect(engine.status().music).toBe("against-all-odds");
  });
  it("skips a file that is missing and plays the next one; with none left it is only quiet", async () => {
    broken.add("beneath-alien-skies"); await engine.unlock(); await go({}); expect(engine.status().music).toBe("the-quiet-distance");
    broken.add("forged-in-steel"); await go({ place: "armory" }); expect(engine.status().music).toBeNull(); expect(engine.status().missing).toContain("forged-in-steel");
  });
  it("leaves out effects that are muted, repeated at once or too many", async () => {
    await engine.unlock(); await vi.advanceTimersByTimeAsync(0);
    engine.cue("select"); engine.cue("select"); await vi.advanceTimersByTimeAsync(0); expect(started).toEqual(["select.webm"]);
    settings.setOff("interface", true); await vi.advanceTimersByTimeAsync(200); engine.cue("select"); await vi.advanceTimersByTimeAsync(0); expect(started.length).toBe(1);
    engine.cue("impact"); await vi.advanceTimersByTimeAsync(0); expect(started.at(-1)).toBe("impact.webm"); // battle has its own volume
  });
  it("rests while the game is not in front, and comes back where it was", async () => {
    await engine.unlock(); await go({ place: "overview" }); const el = media[0];
    focused = false; on.get("blur")!(); await vi.advanceTimersByTimeAsync(600); expect([el.paused, engine.context!.state]).toEqual([true, "suspended"]);
    focused = true; on.get("focus")!(); await vi.advanceTimersByTimeAsync(0); expect([el.paused, media.length]).toEqual([false, 2]);
    settings.changeSettings({ muteUnfocused: false }); focused = false; on.get("blur")!(); await vi.advanceTimersByTimeAsync(600); expect(el.paused).toBe(false);
  });
  it("brings the music back after a result, chapter or defeat piece", async () => {
    await engine.unlock(); await go({ base: true });
    const behind = () => (engine as unknown as { duck: { gain: { value: number } } }).duck.gain.value;
    for (const id of ["beyond-the-horizon", "rise-of-a-civilization", "what-remains"]) {
      engine.playMoment(id); expect(behind()).toBe(0);
      await vi.advanceTimersByTimeAsync(manifest.entries.find((e) => e.id === id)!.out! * 1000 + 100); // its ending begins
      expect(behind(), id).toBe(1);
    }
    // A newer piece keeps the music back until its own ending.
    engine.playMoment("rise-of-a-civilization"); await vi.advanceTimersByTimeAsync(20_000); engine.playMoment("what-remains"); await vi.advanceTimersByTimeAsync(16_000);
    expect(behind()).toBe(0);
  });
  it("keeps a long stay in the settlement varied, and keeps its piece across a short errand", async () => {
    await engine.unlock(); await go({ base: true });
    const heard: string[] = [];
    for (let i = 0; i < 12; i++) {
      const id = engine.status().music!; heard.push(id);
      const el = media.filter((m) => m.src.includes(id)).at(-1)!; el.currentTime = 999; el.fire("timeupdate"); el.fire("ended");
      await vi.advanceTimersByTimeAsync(60_000);
    }
    heard.forEach((id, i) => expect(heard.slice(Math.max(0, i - 2), i), `turn ${i}: ${heard.join()}`).not.toContain(id));
    expect(new Set(heard).size).toBeGreaterThanOrEqual(4);
    const now = engine.status().music!; media.filter((m) => m.src.includes(now)).at(-1)!.currentTime = 25;
    await go({ place: "armory" }, 8000); expect(engine.status().music).toBe("forged-in-steel");
    await go({ base: true }, 8000); expect(engine.status().music).toBe(now);
  });
  it("plays a result once beside the music, and lets go of it", async () => {
    await engine.unlock(); await go({ battle: { side: "attack", over: true } }); engine.playMoment("rise-of-a-civilization"); expect(engine.status().moment).toBe("rise-of-a-civilization");
    const m = media.at(-1)!; m.currentTime = 999; m.fire("timeupdate"); m.fire("ended"); await vi.advanceTimersByTimeAsync(20_000);
    expect(engine.status().moment).toBeNull(); expect(media.filter((x) => x.src.includes("rise")).length).toBe(0);
  });
});
