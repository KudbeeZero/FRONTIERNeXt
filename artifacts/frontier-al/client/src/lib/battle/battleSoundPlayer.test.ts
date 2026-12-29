import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** A stand-in for the browser's audio: blocked until something unlocks it, like a page nobody has clicked yet. */
let started: string[], unlock: () => void, state: "suspended" | "running";
const param = { setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} };
class FakeAudio {
  currentTime = 0; destination = {}; sampleRate = 8_000;
  get state() { return state; }
  resume() { return new Promise<void>((done) => { unlock = () => { state = "running"; done(); }; }); }
  createGain() { return { gain: param, connect() {} }; }
  createOscillator() { return { type: "", frequency: param, connect() {}, start: () => started.push("tone"), stop() {} }; }
}
const cue = { wave: "tone" as const, freq: 220, durationMs: 200, gain: 0.1 };

describe("battle cues", () => {
  beforeEach(() => { vi.resetModules(); vi.useFakeTimers(); started = []; state = "suspended"; vi.stubGlobal("window", { AudioContext: FakeAudio }); });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it("plays at once when the browser allows sound", async () => {
    state = "running";
    const { playBeatSpec } = await import("./battleSoundPlayer");
    playBeatSpec(cue);
    expect(started).toEqual(["tone"]);
  });
  it("plays the cue that itself unlocks the sound", async () => {
    const { playBeatSpec } = await import("./battleSoundPlayer");
    playBeatSpec(cue);
    unlock(); await vi.advanceTimersByTimeAsync(0);
    expect(started).toEqual(["tone"]);
  });
  it("drops cues whose moment has passed instead of playing them all at once later", async () => {
    const { playBeatSpec } = await import("./battleSoundPlayer");
    for (let i = 0; i < 4; i++) { playBeatSpec(cue); await vi.advanceTimersByTimeAsync(1_000); }
    unlock(); await vi.advanceTimersByTimeAsync(0);
    expect(started).toEqual([]);
  });
});
