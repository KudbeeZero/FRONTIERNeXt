/**
 * The one player behind every sound in the game. Music and surroundings stream from media elements, so a long piece is
 * never decoded whole; effects are short and kept decoded. Nothing is loaded and nothing sounds before the player has
 * clicked or pressed a key, and a missing file only means silence.
 */
import { CATEGORIES, categoryGain, getSettings, masterGain, onSettings, type Category } from "./settings";
import { nextPiece, trim } from "./rotation";
import type { Scene } from "./scenes";

export interface Entry { id: string; kind: "music" | "ambience" | "effects"; title: string; role: string; file: string; seconds: number; out?: number; overlap?: number; cues?: Record<string, number>; lufs?: number | null; bytes?: number }
export type Cue = "select" | "open" | "close" | "territory" | "collect" | "construction" | "built" | "officer" | "oath" | "lesson" | "equip" | "chapter" | "threat" | "notice" | "confirmed" | "rejected" | "launch" | "impact" | "swing" | "resolve";
/** Which volume an effect obeys. */
const BATTLE: ReadonlySet<Cue> = new Set<Cue>(["threat", "launch", "impact", "swing", "resolve"]);
/** An effect that is still loading after this long belongs to a moment that has passed. */
const LATE_MS = 400;
const MOST_AT_ONCE = 6;
const SETTLE_MS = 350;
/** From one key to another: the old piece leaves this fast, and the new one waits for most of it. */
const LEAVE_S = 1.8, BREATH_MS = 1300;
/** How far the music steps back for the commander. */
const UNDER_VOICE = 0.3;
const FIRST: readonly Cue[] = ["select", "open", "close", "territory", "rejected", "notice"];

interface Voice { id: string; el: HTMLAudioElement; gain: GainNode; entry: Entry; handed: boolean; fading: boolean; soon?: ReturnType<typeof setTimeout> }

/** One line of music or surroundings: at most one piece leading, others only on their way out. */
class Deck {
  private voices: Voice[] = [];
  private lead: Voice | null = null;
  private tracks: readonly string[] = [];
  private pause = 0;
  private level = 1;
  private waiting: ReturnType<typeof setTimeout> | null = null;
  private places = new Map<string, { t: number; at: number }>();
  private lastId: string | null = null;
  private weights: Scene["weights"];
  private loudness: number | undefined;
  /** What has played lately, in every room, and how many pieces this stay has finished. */
  private heard: string[] = [];
  private finished = 0;
  constructor(private engine: AudioEngine, private bus: AudioNode, private fade: number, private loop: boolean) {}

  get playing(): string | null { return this.lead?.id ?? null; }
  get sounding(): number { return this.voices.length; }
  get position(): number { return this.lead?.el.currentTime ?? 0; }

  /** Moves to a list of pieces. What is playing goes on if it is on the list. */
  go(tracks: readonly string[], o: { pause?: number; level?: number; aligned?: boolean; weights?: Scene["weights"]; loudness?: number } = {}): void {
    if (tracks[0] !== this.tracks[0]) this.finished = 0;
    this.tracks = tracks; this.pause = o.pause ?? 0; this.level = o.level ?? 1; this.weights = o.weights; this.loudness = o.loudness;
    if (this.lead && tracks.includes(this.lead.id)) { if (!this.lead.soon) this.ramp(this.lead, this.gainFor(this.lead.entry), this.fade); return; }
    this.clear();
    const from = o.aligned && this.lead ? this.lead.el.currentTime : undefined;
    // The surroundings are noise and may overlap; two pieces of music in different keys may not.
    const breath = !this.loop && !o.aligned && this.voices.some((v) => !v.el.paused) && tracks.length > 0;
    this.leave(this.lead, breath ? LEAVE_S : this.fade); this.lead = null;
    if (tracks.length) this.start(this.unfinished() ?? this.pick(), from, 0, breath ? BREATH_MS : 0);
  }
  /** The one after the last played, so a visit does not always open with the same piece. */
  private pick(): string {
    if (this.weights) return nextPiece(this.tracks, this.heard, this.weights);
    const i = this.lastId ? this.tracks.indexOf(this.lastId) : -1; return this.tracks[(i + 1) % this.tracks.length];
  }
  /** In a room with a rotation, stepping out and back within three minutes finds the same piece still going. */
  private unfinished(): string | undefined {
    if (!this.weights) return undefined;
    return [...this.places].filter(([id, p]) => this.tracks.includes(id) && p.t > 0 && Date.now() - p.at < 180_000).sort((a, b) => b[1].at - a[1].at)[0]?.[0];
  }
  private gainFor(entry: Entry): number { return this.level * (this.loudness === undefined ? 1 : trim(entry.lufs, this.loudness)); }

  private start(id: string, from?: number, tries = 0, wait = 0): void {
    const ac = this.engine.context, entry = this.engine.entry(id);
    if (!ac || tries > this.tracks.length) return;
    if (!entry || this.engine.missing.has(id)) { const next = this.tracks.find((t) => t !== id && !this.engine.missing.has(t) && this.engine.entry(t)); if (next) this.start(next, undefined, tries + 1, wait); return; }
    const el = new Audio(this.engine.url(entry)); el.preload = "auto";
    const gain = ac.createGain(); gain.gain.value = 0;
    ac.createMediaElementSource(el).connect(gain); gain.connect(this.bus);
    const voice: Voice = { id, el, gain, entry, handed: false, fading: false };
    // Coming back to a place soon continues its piece instead of starting it over.
    const left = this.places.get(id), at = from ?? (left && Date.now() - left.at < 180_000 ? left.t : 0);
    if (at > 0 && at < (entry.out ?? entry.seconds) - 8) el.currentTime = at;
    el.addEventListener("error", () => { this.engine.missing.add(id); this.drop(voice); if (this.lead === voice) { this.lead = null; const next = this.tracks.find((t) => !this.engine.missing.has(t)); if (next) this.start(next); } }, { once: true });
    el.addEventListener("timeupdate", () => { if (!voice.handed && this.lead === voice && el.currentTime >= (entry.out ?? entry.seconds)) this.handOver(voice); });
    el.addEventListener("ended", () => { if (!voice.handed && this.lead === voice) this.handOver(voice); this.drop(voice); }, { once: true });
    this.voices.push(voice); this.lead = voice; this.lastId = id;
    if (!this.loop && this.heard[this.heard.length - 1] !== id) this.heard = [...this.heard.slice(-7), id];
    const begin = () => { voice.soon = undefined; this.ramp(voice, this.gainFor(entry), at > 0 || this.loop ? this.fade : Math.min(this.fade, 1.2)); if (!this.engine.resting) void el.play().catch(() => { /* asked again when the page may play */ }); };
    if (wait) voice.soon = setTimeout(begin, wait); else begin();
  }
  /** The last chord rings on while the next piece comes in, after a rest if the scene wants one. */
  private handOver(voice: Voice): void {
    voice.handed = true; this.places.delete(voice.id);
    if (this.loop) { this.ramp(voice, 0, voice.entry.overlap ?? 2); this.start(this.pick()); return; }
    this.lead = null;
    // In a rotation, every third piece is followed by a longer quiet: silence is part of the score.
    const rest = this.weights && ++this.finished % 3 === 0 ? this.pause * 3 : this.pause;
    this.waiting = setTimeout(() => { this.waiting = null; if (this.tracks.length && !this.lead) this.start(this.pick()); }, rest * 1000 + (rest ? (voice.entry.seconds - (voice.entry.out ?? 0)) * 1000 : 0));
  }
  private leave(voice: Voice | null, fade = this.fade): void {
    if (!voice) return;
    voice.fading = true;
    if (voice.soon) { clearTimeout(voice.soon); this.drop(voice); return; } // it had not begun
    this.places.set(voice.id, { t: voice.el.currentTime, at: Date.now() });
    this.ramp(voice, 0, fade); setTimeout(() => this.drop(voice), fade * 1000 + 120);
  }
  private ramp(voice: Voice, to: number, seconds: number): void {
    const ac = this.engine.context; if (!ac) return;
    const g = voice.gain.gain; g.cancelScheduledValues(ac.currentTime); g.setValueAtTime(g.value, ac.currentTime); g.linearRampToValueAtTime(to, ac.currentTime + seconds);
  }
  private drop(voice: Voice): void {
    if (!this.voices.includes(voice)) return;
    this.voices = this.voices.filter((v) => v !== voice); if (this.lead === voice && voice.handed) this.lead = null;
    voice.el.pause(); voice.gain.disconnect(); voice.el.removeAttribute("src"); voice.el.load();
  }
  private clear(): void { if (this.waiting) clearTimeout(this.waiting); this.waiting = null; }
  rest(): void { for (const v of this.voices) v.el.pause(); }
  wake(): void { for (const v of this.voices) if (!v.soon) void v.el.play().catch(() => { /* asked again on the next click */ }); }
  /** Once through and then nothing: a result, a chapter. */
  once(id: string): void { this.go([id], { pause: 0 }); if (this.lead) { const v = this.lead; v.handed = true; } this.tracks = []; }
  stop(): void { this.clear(); this.tracks = []; this.leave(this.lead); this.lead = null; }
}

export class AudioEngine {
  context: AudioContext | null = null;
  readonly missing = new Set<string>();
  resting = false;
  private entries = new Map<string, Entry>();
  private master!: GainNode;
  private duck!: GainNode;
  private under!: GainNode;
  private bus!: Record<Category, GainNode>;
  private music: Deck | null = null;
  private bed: Deck | null = null;
  private moment: Deck | null = null;
  private buffers = new Map<Cue, Promise<AudioBuffer | null>>();
  private live = 0;
  private lastCue = new Map<Cue, number>();
  private wanted: Scene | null = null;
  private current: Scene | null = null;
  private settle: ReturnType<typeof setTimeout> | null = null;
  private yielded = false;
  private channel: BroadcastChannel | null = null;
  private ready: Promise<void> | null = null;
  private momentUntil = 0;
  /** Which one-off piece the music is waiting for; only that one may bring it back. */
  private momentNo = 0;
  private listeners = new Set<() => void>();
  constructor(private base = "/audio/") {}

  entry(id: string): Entry | undefined { return this.entries.get(id); }
  url(e: Entry): string { return this.base + e.file; }
  get unlocked(): boolean { return !!this.context; }
  subscribe = (l: () => void) => { this.listeners.add(l); return () => { this.listeners.delete(l); }; };
  private tell(): void { this.listeners.forEach((l) => l()); }

  /** Waits for the player's first click or key; before that a browser would refuse, and a game should. */
  arm(): () => void {
    if (typeof window === "undefined") return () => {};
    const go = () => void this.unlock();
    window.addEventListener("pointerdown", go); window.addEventListener("keydown", go);
    return () => { window.removeEventListener("pointerdown", go); window.removeEventListener("keydown", go); };
  }

  unlock(): Promise<void> {
    if (this.context) { if (!this.resting && this.context.state === "suspended") { void this.context.resume().catch(() => {}); this.music?.wake(); this.bed?.wake(); } return this.ready ?? Promise.resolve(); }
    const AC = typeof window === "undefined" ? undefined : window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return Promise.resolve();
    let ac: AudioContext;
    try { ac = new AC({ latencyHint: "interactive" }); } catch { return Promise.resolve(); }
    this.context = ac;
    this.master = ac.createGain(); this.master.gain.value = 0; this.master.connect(ac.destination);
    this.under = ac.createGain(); this.under.connect(this.master);
    this.duck = ac.createGain(); this.duck.connect(this.under);
    this.bus = Object.fromEntries(CATEGORIES.map((c) => { const g = ac.createGain(); g.gain.value = categoryGain(getSettings(), c); g.connect(c === "music" ? this.duck : this.master); return [c, g]; })) as Record<Category, GainNode>;
    // A result plays beside the music, which steps back for it, so it hangs on the music volume but not on the ducking.
    const own = ac.createGain(); own.connect(this.under);
    const follow = () => { const s = getSettings(); this.to(own, categoryGain(s, "music"), 0.08); for (const c of CATEGORIES) this.to(this.bus[c], categoryGain(s, c), 0.08); if (!this.resting) this.to(this.master, masterGain(s), 0.08); this.presence(); };
    this.music = new Deck(this, this.bus.music, 2.8, false); this.bed = new Deck(this, this.bus.ambience, 4, true); this.moment = new Deck(this, own, 0.6, false);
    own.gain.value = categoryGain(getSettings(), "music");
    onSettings(follow);
    this.watchPage();
    void ac.resume().catch(() => {});
    // The first sound of a visit comes up slowly.
    this.to(this.master, masterGain(getSettings()), 3.5);
    this.ready = fetch(`${this.base}audio-manifest.json`).then((r) => (r.ok ? r.json() : { entries: [] })).then((m: { entries?: Entry[] }) => { for (const e of m.entries ?? []) this.entries.set(e.id, e); }).catch(() => { /* no sound files: the game stays playable */ })
      .then(() => { this.enter(); this.tell(); void this.warm(); });
    return this.ready;
  }
  private to(node: GainNode, value: number, seconds: number): void {
    const now = this.context!.currentTime; node.gain.cancelScheduledValues(now); node.gain.setValueAtTime(node.gain.value, now); node.gain.linearRampToValueAtTime(value, now + seconds);
  }
  private async warm(): Promise<void> { for (const c of FIRST) await this.buffer(c); }

  /** Says where the player is. A quick walk through several rooms only counts where it ends. */
  enterScene(scene: Scene): void {
    this.wanted = scene;
    if (this.settle) clearTimeout(this.settle);
    this.settle = setTimeout(() => { this.settle = null; this.enter(); }, this.current ? SETTLE_MS : 0);
  }
  /** The page with the game on it was left. */
  silence(): void { if (this.settle) clearTimeout(this.settle); this.settle = null; this.wanted = null; this.current = null; this.music?.stop(); this.bed?.stop(); this.endMoment(); }
  private enter(): void {
    const s = this.wanted; if (!s || !this.music || !this.bed || !this.entries.size) return;
    this.current = s;
    this.music.go(s.tracks, { pause: s.pause, level: s.music, aligned: s.aligned, weights: s.weights, loudness: s.loudness });
    this.bed.go(s.bed ? [s.bed] : [], { level: s.bedLevel });
    this.tell();
  }

  /** A piece that belongs to one moment. The music steps back, and returns by itself. */
  playMoment(id: string): void {
    const e = this.entries.get(id); if (!e || !this.moment || !this.context || this.resting) return;
    this.moment.once(id); this.momentUntil = Date.now() + e.seconds * 1000;
    this.to(this.duck, 0, 0.8);
    // The music comes back as the piece's ending begins, which is before its last sample.
    const mine = ++this.momentNo;
    setTimeout(() => { if (mine === this.momentNo && this.context) this.to(this.duck, 1, 4); }, (e.out ?? e.seconds) * 1000);
  }
  endMoment(): void { if (!this.moment || Date.now() >= this.momentUntil) return; this.momentUntil = 0; this.momentNo++; this.moment.stop(); this.to(this.duck, 1, 2.5); }

  /** The music steps back while the commander speaks. */
  talking(on: boolean): void { if (this.context) this.to(this.under, on ? UNDER_VOICE : 1, on ? 0.35 : 1.4); }

  /** A spoken recording, on the voice volume. Null when it cannot be played. */
  async speak(url: string): Promise<{ ended: Promise<void>; stop(): void } | null> {
    const ac = this.context; if (!ac || this.resting) return null;
    const b = await fetch(url).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error("missing")))).then((d) => ac.decodeAudioData(d)).catch(() => null);
    if (!b || this.resting) return null;
    const src = ac.createBufferSource(); src.buffer = b; src.connect(this.bus.voice);
    const ended = new Promise<void>((done) => { src.onended = () => { src.disconnect(); done(); }; }); src.start();
    return { ended, stop: () => { try { src.stop(); } catch { /* it was over */ } } };
  }

  private buffer(cue: Cue): Promise<AudioBuffer | null> {
    let b = this.buffers.get(cue);
    if (!b) { const e = this.entries.get(cue), ac = this.context; b = !e || !ac ? Promise.resolve(null) : fetch(this.url(e)).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error("missing")))).then((d) => ac.decodeAudioData(d)).catch(() => { this.missing.add(cue); return null; }); if (e && ac) this.buffers.set(cue, b); }
    return b;
  }
  /** A short sound for something that has happened. Too many, too fast or too late: it is left out. */
  cue(cue: Cue, o: { level?: number; patient?: boolean } = {}): void {
    const s = getSettings(), group: Category = BATTLE.has(cue) ? "battle" : "interface";
    if (!this.context || this.resting || s.muted || s.off.effects || s.off[group] || this.live >= MOST_AT_ONCE) return;
    const asked = Date.now(); if (asked - (this.lastCue.get(cue) ?? 0) < 150) return;
    this.lastCue.set(cue, asked);
    void this.buffer(cue).then((b) => {
      const ac = this.context; if (!b || !ac || this.resting || Date.now() - asked > (o.patient ? 3000 : LATE_MS)) return;
      const src = ac.createBufferSource(), g = ac.createGain(); src.buffer = b; g.gain.value = o.level ?? 1; src.connect(g); g.connect(this.bus[group]);
      this.live++; src.onended = () => { this.live--; g.disconnect(); }; src.start();
    });
  }

  /** Rests when the page is out of sight (if the player wants that) or another tab of the game is in use. */
  private watchPage(): void {
    const look = () => this.presence();
    document.addEventListener("visibilitychange", look); window.addEventListener("blur", look);
    window.addEventListener("focus", () => { this.yielded = false; this.channel?.postMessage("mine"); this.presence(); });
    if (typeof BroadcastChannel !== "undefined") { this.channel = new BroadcastChannel("frontier-audio"); this.channel.onmessage = () => { this.yielded = true; this.presence(); }; this.channel.postMessage("mine"); }
  }
  private presence(): void {
    const s = getSettings(), away = document.hidden || !document.hasFocus();
    const rest = s.muted || (this.yielded && away) || (away && s.muteUnfocused); if (rest === this.resting || !this.context) return;
    this.resting = rest; const ac = this.context;
    if (rest) { this.to(this.master, 0, 0.35); setTimeout(() => { if (!this.resting) return; for (const d of [this.music, this.bed, this.moment]) d?.rest(); void ac.suspend().catch(() => {}); }, 420); }
    else { void ac.resume().catch(() => {}); for (const d of [this.music, this.bed, this.moment]) d?.wake(); this.to(this.master, masterGain(s), 0.9); }
    this.tell();
  }

  /** For the showcase, tests and measurements. */
  status() { return { unlocked: this.unlocked, resting: this.resting, scene: this.current?.id ?? null, music: this.music?.playing ?? null, at: this.music?.position ?? 0, bed: this.bed?.playing ?? null, moment: this.moment?.playing ?? null, streams: (this.music?.sounding ?? 0) + (this.bed?.sounding ?? 0) + (this.moment?.sounding ?? 0), effects: this.live, decoded: this.buffers.size, missing: [...this.missing] }; }
}

export const audio = new AudioEngine();
