/**
 * Spoken lines. They are recordings that belong to the game (script/voices), played from this computer like any other
 * sound: nothing is asked of a voice service here. Every line only repeats what the screen shows, so without a
 * recording it is simply quiet. One line at a time; what matters more goes first.
 */
import { useSyncExternalStore } from "react";
import { audio } from "./engine";
import { categoryGain, getSettings, masterGain, onSettings } from "./settings";

export interface VoiceLine { id: string; character: string; name: string; /** 1 warning … 6 remark */ priority: number; text: string; file: string; seconds: number }
export interface Sounding { ended: Promise<void>; stop(): void }
export interface VoiceWorld {
  /** The lines that are recorded, by id. */
  list(): Promise<Record<string, Omit<VoiceLine, "id">>>;
  play(file: string): Promise<Sounding | null>;
  /** The player has clicked, and the game is in front. */
  mayPlay(): boolean; talking(on: boolean): void;
}
/** The same announcement is not made again within this time. */
const AGAIN_MS = 45_000;
/** A line that had to wait longer than this belongs to a moment that has passed. */
const LATE_MS = 9_000;
const MOST_WAITING = 3;
interface Waiting { line: VoiceLine; at: number; passage: boolean }

export class VoicePlayer {
  now: VoiceLine | null = null;
  private last: VoiceLine | null = null;
  private sound: Sounding | null = null;
  private waiting: Waiting[] = [];
  private lines: Record<string, Omit<VoiceLine, "id">> | null = null;
  private asked: Promise<void> | null = null;
  private said = new Map<string, number>();
  private turn = 0;
  private listeners = new Set<() => void>();
  constructor(private w: VoiceWorld) { onSettings(() => { if (this.now && !this.audible()) this.stop(); }); }

  subscribe = (l: () => void) => { this.listeners.add(l); return () => { this.listeners.delete(l); }; };
  private tell() { this.listeners.forEach((l) => l()); }
  private audible() { const s = getSettings(); return masterGain(s) > 0 && categoryGain(s, "voice") > 0; }
  private async ready() { this.asked ??= this.w.list().then((l) => { this.lines = l; }, () => { this.asked = null; }); await this.asked; return this.lines ?? {}; }
  /** For the settings: is there anything to hear? */
  async recorded(): Promise<number> { return Object.keys(await this.ready()).length; }

  /** `what` is one line, or the common start of several that mean the same; then they take turns. */
  say(what: string): void {
    if (!this.audible() || !this.w.mayPlay()) return;
    const t = Date.now(); if (t - (this.said.get(what) ?? -Infinity) < AGAIN_MS) return;
    const turn = this.turn;
    void this.ready().then((all) => {
      if (turn !== this.turn) return;
      const ids = all[what] ? [what] : Object.keys(all).filter((id) => id.startsWith(`${what}.`)); if (!ids.length) return;
      const before = ids.indexOf(this.last?.id ?? ""), id = ids[before >= 0 ? (before + 1) % ids.length : Math.floor(Math.random() * ids.length)];
      const line = { id, ...all[id] };
      if (this.now) {
        const interrupts = line.priority < this.now.priority && (line.priority === 1 || this.now.priority >= 5);
        if (!interrupts) { if (line.priority <= 4) this.wait({ line, at: t, passage: false }); return; }
        this.said.set(what, t); this.waiting = this.waiting.filter((x) => !x.passage); this.begin(line); return;
      }
      this.said.set(what, t); this.begin(line);
    });
  }
  /** Several lines that belong together, in order. They replace a passage that is still being spoken. */
  passage(ids: readonly string[]): void {
    this.waiting = this.waiting.filter((x) => !x.passage); if (this.now && this.now.priority > 1) this.cut();
    if (!this.audible() || !this.w.mayPlay()) return;
    const turn = ++this.turn;
    void this.ready().then((all) => {
      if (turn !== this.turn) return;
      this.waiting.push(...ids.filter((id) => all[id]).map((id) => ({ line: { id, ...all[id] }, at: Infinity, passage: true }))); if (!this.now) this.next();
    });
  }
  private wait(x: Waiting) { if (this.waiting.length < MOST_WAITING) { this.waiting.push(x); this.waiting.sort((a, b) => a.line.priority - b.line.priority); } }
  private next() { for (;;) { const x = this.waiting.shift(); if (!x) return; if (Date.now() - x.at > LATE_MS) continue; this.begin(x.line); return; } }
  private begin(line: VoiceLine) {
    this.sound?.stop(); this.sound = null; this.now = line; this.last = line; this.w.talking(true); this.tell();
    const over = () => { if (this.now !== line) return; this.now = null; this.sound = null; this.next(); if (!this.now) this.w.talking(false); this.tell(); };
    void this.w.play(line.file).catch(() => null).then((s) => { if (this.now !== line) { s?.stop(); return; } if (!s) { over(); return; } this.sound = s; void s.ended.then(over); });
  }
  private cut() { const s = this.sound; this.now = null; this.sound = null; s?.stop(); this.w.talking(false); this.tell(); }
  /** On to what comes next. */
  skip(): void { if (!this.now) return; this.cut(); this.next(); if (this.now) this.w.talking(true); }
  stop(): void { this.turn++; this.waiting = []; if (this.now) this.cut(); }
  /** The last line once more, because the player asked. */
  again(): void { if (this.last && this.audible() && this.w.mayPlay()) this.begin({ ...this.last }); }
  get canRepeat(): boolean { return !!this.last; }
}

export const commanderVoice = new VoicePlayer({
  list: () => fetch("/audio/voices/voices.json").then((r) => (r.ok && /json/.test(r.headers.get("content-type") ?? "") ? r.json() : { entries: {} })).then((j: { entries?: Record<string, Omit<VoiceLine, "id">> }) => j.entries ?? {}),
  play: (file) => audio.speak(`/audio/voices/${file}`), mayPlay: () => audio.unlocked && !audio.resting, talking: (on) => audio.talking(on),
});
// Leaving the game's window ends the line with the music.
audio.subscribe(() => { if (audio.resting && commanderVoice.now) commanderVoice.stop(); });
export const useSpokenLine = () => useSyncExternalStore(commanderVoice.subscribe, () => commanderVoice.now, () => null);
