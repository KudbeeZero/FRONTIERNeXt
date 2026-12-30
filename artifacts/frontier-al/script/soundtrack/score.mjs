// The FRONTIER score. One theme, written for this game, runs through every piece; what changes is who plays it and how.
import { Mix, boom, cymbal, drum, noise, riser, rnd, sing, snare, srand, strike, taiko, tick } from "./synth.mjs";

const SCALE = { minor: [0, 2, 3, 5, 7, 8, 10], dorian: [0, 2, 3, 5, 7, 9, 10], major: [0, 2, 4, 5, 7, 9, 11], lydian: [0, 2, 4, 6, 7, 9, 11], harmonic: [0, 2, 3, 5, 7, 8, 11], phrygian: [0, 1, 3, 5, 7, 8, 10] };

/**
 * The FRONTIER theme, as steps of the scale so it can turn from minor to major. [step, beats]; 8 is the octave.
 * A step, then a leap of a fourth that hangs: the call. Every answer reaches a little further before it comes home.
 */
const THEME_A = [[[1, 1.5], [2, 0.5], [5, 2]], [[4, 1], [3, 0.5], [2, 0.5], [0, 2]], [[3, 1.5], [4, 0.5], [7, 2]], [[5, 4]], [[8, 1.5], [7, 0.5], [5, 2]], [[6, 1], [5, 0.5], [4, 0.5], [3, 2]], [[4, 1.5], [5, 0.5], [2, 2]], [[1, 4]]];
const THEME_B = [[[6, 2], [5, 2]], [[3, 4]], [[4, 2], [6, 2]], [[5, 4]], [[8, 2], [9, 1], [7, 1]], [[6, 2], [5, 2]], [[4, 1], [3, 1], [2, 2]], [[5, 4]]];
/** Only the call and its first answer: enough to recognise, with room around it. */
const CALL = [[[1, 1.5], [2, 0.5], [5, 2]], [[5, 4]], [[4, 1], [3, 0.5], [2, 0.5], [0, 2]], [[0, 4]], [[3, 1.5], [4, 0.5], [7, 2]], [[7, 4]], [[5, 4]], []];
const CHORDS = { A: { min: [1, 7, 3, 5, 1, 6, 7, 1], maj: [1, 5, 3, 5, 1, 4, 5, 1] }, B: { min: [6, 3, 4, 5, 1, 6, 7, 5], maj: [4, 1, 2, 5, 6, 4, 5, 5] }, call: { min: [1, 1, 7, 7, 3, 3, 5, 5], maj: [1, 1, 5, 5, 3, 3, 5, 5] } };
const TUNES = { A: THEME_A, B: THEME_B, call: CALL };

/** Writes one piece bar by bar. `key` is the midi note of the first step, near D3. */
class Piece {
  constructor({ bpm, key, mode, bars, tail = 7, beats = 4, lead = 0 }) { Object.assign(this, { bpm, key, mode, bars, beats, lead }); this.beat = 60 / bpm; this.barLength = beats * this.beat; this.out = lead + bars * this.barLength; this.mix = new Mix(this.out + tail); this.tail = tail; }
  at(bar, beat = 0) { return this.lead + bar * this.barLength + beat * this.beat; }
  late(a = 0.012) { return (rnd() - 0.4) * a; }
  note(step, octave = 0) { const s = SCALE[this.mode], i = step - 1; return this.key + 12 * (octave + Math.floor(i / 7)) + s[((i % 7) + 7) % 7]; }
  chord(root) { return [0, 2, 4].map((d) => root + d); }
  progression(tune) { return CHORDS[tune][["major", "lydian"].includes(this.mode) ? "maj" : "min"]; }

  /** The melody. Instruments may share it at different octaves. */
  tune(bar, name, players, { from = 0, to = 8, stretch = 1 } = {}) {
    TUNES[name].slice(from, to).forEach((notes, i) => { let b = 0; for (const [step, len] of notes) { for (const [voice, octave, gain, o = {}] of players) { const t = this.at(bar + i * stretch, b * stretch) + this.late(), d = len * stretch * this.beat; if (["piano", "harp", "celesta", "bell"].includes(voice)) strike(this.mix, voice, t, this.note(step, octave), gain * (len > 1 ? 1 : 0.85), o); else sing(this.mix, voice, t, this.note(step, octave), d * 0.96, gain * (len > 1 ? 1 : 0.9), { bright: 0.55, send: 0.4, ...o }); } b += len; } });
  }
  /** Long chords. The upper voices stay close to where they were, so the harmony moves without jumping. */
  pad(bar, roots, voice, octave, gain, { each = 1, low = false, ...o } = {}) {
    let last = null; roots.forEach((root, i) => { let notes = this.chord(root).map((s) => this.note(s, octave)); if (last) notes = notes.map((n) => { const mid = (last[0] + last[last.length - 1]) / 2; while (n - mid > 6) n -= 12; while (mid - n > 6) n += 12; return n; }).sort((a, b) => a - b); last = notes; for (const n of low ? [notes[0]] : notes) sing(this.mix, voice, this.at(bar + i * each) + this.late(0.03), n, each * this.barLength * 1.02, gain, { send: 0.45, swell: 0.3, ...o }); });
  }
  bass(bar, roots, voice, gain, { each = 1, octave = -1, pattern = [[0, null]], ...o } = {}) { roots.forEach((root, i) => { for (const [b, d] of pattern) sing(this.mix, voice, this.at(bar + i * each, b), this.note(((root - 1) % 7) + 1, octave), (d ?? this.beats * each) * this.beat * 0.96, gain, { send: 0.15, ...o }); }); }
  /** A moving figure over the chords. `figure`: chord tone per step (3 is the first an octave up), null rests. */
  figure(bar, roots, voice, octave, gain, { figure = [0, 1, 2, 3, 2, 1], step = 0.5, len = 0.9, accent = 4, ...o } = {}) {
    let k = 0; const per = Math.round(this.beats / step); roots.forEach((root, i) => { for (let n = 0; n < per; n++, k++) { const f = figure[k % figure.length]; if (f === null) continue; const s = this.chord(root)[f % 3] + 7 * Math.floor(f / 3), t = this.at(bar + i, n * step) + this.late(0.008), g = gain * (n % accent === 0 ? 1 : 0.62 + rnd() * 0.14); if (["piano", "harp", "celesta", "bell", "anvil"].includes(voice)) strike(this.mix, voice, t, this.note(s, octave), g, o); else sing(this.mix, voice, t, this.note(s, octave), step * this.beat * len, g, { bright: 0.5, swell: 0, ...o }); } });
  }
  /** Drums from text: one letter a step. T/t taiko, B boom, K/k timpani on the root, S/s snare, x tick, C cymbal. */
  drums(bar, bars, text, gain, { step = 0.25, root = 1 } = {}) {
    const p = text.replace(/[ |]/g, ""); const n = Math.round((bars * this.beats) / step); for (let i = 0; i < n; i++) { const c = p[i % p.length], t = this.at(bar, i * step) + this.late(0.01), g = gain * (0.9 + rnd() * 0.2); if (c === "T") taiko(this.mix, t, g, -0.2); else if (c === "t") taiko(this.mix, t, g * 0.45, 0.25); else if (c === "B") boom(this.mix, t, g * 1.2); else if (c === "K" || c === "k") strike(this.mix, "timpani", t, this.note(root, -1), g * (c === "K" ? 1.1 : 0.5), { send: 0.4 }); else if (c === "S" || c === "s") snare(this.mix, t, g * (c === "S" ? 0.6 : 0.2)); else if (c === "x") tick(this.mix, t, g * 0.35); else if (c === "C") cymbal(this.mix, t, g * 0.5); }
  }
  roll(bar, beats, gain) { const n = Math.floor(beats * 6); for (let i = 0; i < n; i++) strike(this.mix, "timpani", this.at(bar) + (i / 6) * this.beat, this.note(1, -1), gain * (0.15 + 0.85 * (i / n) ** 2), { decay: 0.5, send: 0.4 }); cymbal(this.mix, this.at(bar), gain * 0.5, beats * this.beat); }
}
const wind = (m, t, dur, gain, lo, hi, rate = 0.11) => { const a = rnd() * 6; noise(m, t, dur, gain, { lo, hi, stereo: true, send: 0.35, shape: (u) => (0.45 + 0.35 * Math.sin(u * dur * rate * 6.28 + a) + 0.2 * Math.sin(u * dur * rate * 16 + a * 2)) * Math.min(1, u * dur, (1 - u) * dur), sweep: (u) => hi * (0.7 + 0.3 * Math.sin(u * dur * rate * 6.28 + a)) }); };
const X = (list, n) => Array.from({ length: n }, () => list).flat();

/** Every piece returns { mix, out }: `out` is the moment the next piece may come in, while the last chord still rings. */
const PIECES = {
  "the-last-frontier": { title: "The Last Frontier", role: "Main theme", make() {
    const p = new Piece({ bpm: 72, key: 50, mode: "dorian", bars: 44, tail: 9 }), A = p.progression("A"), B = p.progression("B");
    sing(p.mix, "sub", 0, p.note(1, -1), p.barLength * 4, 0.16, { attack: 3 }); wind(p.mix, 0, p.barLength * 6, 0.04, 300, 1400); p.pad(0, [1, 1], "analog", 0, 0.07, { each: 2 });
    p.tune(0, "call", [["horn", 0, 0.26, { bright: 0.3, send: 0.7 }], ["celesta", 1, 0.13, { send: 0.7 }]], { to: 4 });
    p.pad(4, A, "analog", -1, 0.12); p.pad(4, A, "strings", 0, 0.1, { bright: 0.3 }); p.bass(4, A, "basses", 0.2); p.tune(4, "A", [["horn", 0, 0.34]]);
    p.pad(12, A, "strings", 0, 0.14); p.pad(12, A, "choir", 0, 0.08, { bright: 0.2 }); p.bass(12, A, "basses", 0.24); p.figure(12, A, "harp", 0, 0.12); p.tune(12, "A", [["violin", 1, 0.22], ["strings", 0, 0.14]]); p.drums(12, 8, "K... .... ..k. ....", 0.35);
    p.pad(20, B, "strings", 0, 0.16); p.pad(20, B, "horn", -1, 0.1); p.bass(20, B, "basses", 0.28); p.figure(20, B, "spiccato", 0, 0.1, { figure: [0, 2, 3, 2], step: 0.5 }); p.tune(20, "B", [["strings", 1, 0.24, { bright: 0.65 }], ["horn", 0, 0.2]]); p.drums(20, 8, "T... .... t... ..t. T... .... t... t.t.", 0.4); p.roll(27, 4, 0.5);
    p.drums(28, 1, "B", 0.8, { step: 4 }); cymbal(p.mix, p.at(28), 0.3); p.pad(28, A, "strings", 0, 0.2, { bright: 0.6 }); p.pad(28, A, "choir", 0, 0.2, { bright: 0.75 }); p.pad(28, A, "brass", -1, 0.14, { bright: 0.45 }); p.bass(28, A, "basses", 0.34); p.bass(28, A, "sub", 0.2); p.figure(28, A, "spiccato", 0, 0.13, { figure: [0, 0, 2, 0, 3, 0, 2, 0], step: 0.25, accent: 4 }); p.tune(28, "A", [["brass", 0, 0.34, { bright: 0.75 }], ["strings", 1, 0.28, { bright: 0.75 }], ["horn", 0, 0.24]]); p.drums(28, 8, "T..t ..t. T..t t.t.", 0.55);
    p.pad(36, [6, 4, 7, 1], "strings", 0, 0.13, { bright: 0.35 }); p.pad(36, [6, 4, 7, 1], "choir", 0, 0.08, { bright: 0.2 }); p.bass(36, [6, 4, 7, 1], "basses", 0.2); p.tune(36, "call", [["horn", 0, 0.24]], { to: 4 }); p.pad(40, [1], "analog", 0, 0.13, { each: 4 }); p.tune(40, "A", [["piano", 1, 0.2, { send: 0.6 }]], { to: 1 }); strike(p.mix, "celesta", p.at(42), p.note(8, 1), 0.14, { send: 0.7 }); sing(p.mix, "sub", p.at(40), p.note(1, -1), p.barLength * 4, 0.25);
    return p; } },

  // The opening screen follows these bars (client/src/lib/introCinematic.ts): the planet at bar 1, the name at bar 3, the words at bar 4.
  "a-world-awakens": { title: "A World Awakens", role: "Opening", cues: { planet: 1, title: 3, words: 4 }, make() {
    const p = new Piece({ bpm: 66, key: 50, mode: "dorian", bars: 22, tail: 8 }), A = p.progression("A"), B = p.progression("B");
    sing(p.mix, "sub", 0, p.note(1, -1), 11, 0.18, { attack: 1 }); wind(p.mix, 0, 20, 0.06, 200, 1100); p.pad(0, [1], "analog", 0, 0.12, { each: 1, attack: 1 }); strike(p.mix, "bell", 0.3, p.note(1, 1), 0.07, { send: 0.9 }); strike(p.mix, "celesta", p.at(0, 2.5), p.note(5, 1), 0.09, { send: 0.8 });
    p.pad(1, [6, 7], "strings", 0, 0.16, { bright: 0.4 }); p.pad(1, [6, 7], "choir", 0, 0.1, { bright: 0.2 }); p.bass(1, [6, 7], "basses", 0.22); p.tune(1, "A", [["strings", 0, 0.12]], { from: 1, to: 2 }); riser(p.mix, p.at(1, 2), p.barLength * 1.5, 0.09); p.roll(2, 4, 0.32);
    cymbal(p.mix, p.at(3), 0.2); p.drums(3, 1, "B", 0.6, { step: 4 }); p.pad(3, A, "strings", 0, 0.18, { bright: 0.55 }); p.pad(3, A, "choir", 0, 0.14, { bright: 0.6 }); p.bass(3, A, "basses", 0.28); p.tune(3, "A", [["horn", 0, 0.36], ["strings", 1, 0.2, { bright: 0.6 }]]); p.drums(3, 8, "K... .... .... ..k.", 0.32);
    p.pad(11, B, "analog", 0, 0.1); p.pad(11, B, "strings", 0, 0.09, { bright: 0.25 }); p.figure(11, B, "harp", 0, 0.07); p.tune(11, "B", [["flute", 1, 0.18], ["piano", 1, 0.09]]); p.pad(19, [1], "analog", 0, 0.11, { each: 3 }); p.tune(19, "call", [["celesta", 1, 0.09, { send: 0.8 }]], { to: 2 }); return Object.assign(p, { cueTimes: Object.fromEntries(Object.entries(this.cues).map(([k, bar]) => [k, +p.at(bar).toFixed(2)])) }); } },

  "beneath-alien-skies": { title: "Beneath Alien Skies", role: "The planet", make() {
    const p = new Piece({ bpm: 56, key: 48, mode: "lydian", bars: 32, tail: 10 }), H = [1, 1, 2, 2, 5, 5, 1, 1];
    wind(p.mix, 0, p.out + 6, 0.045, 250, 1500, 0.05); for (const b of [0, 8, 24]) p.pad(b, [1, 2, 5, 1], "analog", 0, 0.17, { each: 2 }); p.pad(16, [6, 4, 2, 5], "analog", 0, 0.17, { each: 2 }); p.bass(0, [1, 2, 5, 1, 1, 2, 5, 1, 6, 4, 2, 5, 1, 2, 5, 1], "sub", 0.14, { each: 2, attack: 1.2 });
    p.pad(8, [1, 2, 5, 1], "strings", 1, 0.07, { each: 2, bright: 0.25, attack: 1.6 }); p.tune(8, "call", [["flute", 1, 0.14, { send: 0.7 }]]); p.pad(16, [6, 4, 2, 5], "choir", 0, 0.09, { each: 2, bright: 0.15, attack: 1.8 }); p.tune(16, "B", [["horn", 0, 0.13, { bright: 0.2, send: 0.7 }]]);
    H.concat(H, H, H).forEach((r, i) => { if (rnd() < 0.72) for (const [b, s] of [[rnd() < 0.5 ? 0.5 : 1, 0], [2.5, 2], [3.25, 4]]) if (rnd() < 0.62) strike(p.mix, rnd() < 0.55 ? "celesta" : "piano", p.at(i, b), p.note(r + s, rnd() < 0.4 ? 2 : 1), 0.055 + rnd() * 0.03, { pan: rnd() * 1.4 - 0.7, send: 0.85 }); }); return p; } },

  "the-quiet-distance": { title: "The Quiet Distance", role: "The planet, second piece", make() {
    const p = new Piece({ bpm: 60, key: 45, mode: "dorian", bars: 32, tail: 10 });
    wind(p.mix, 0, p.out + 6, 0.05, 180, 900, 0.04); const C = [1, 4, 1, 7, 3, 4, 6, 1]; p.pad(0, C, "analog", 0, 0.16, { each: 2 }); p.pad(16, C, "analog", 0, 0.16, { each: 2 }); p.bass(0, [...C, ...C], "sub", 0.15, { each: 2, attack: 1.4 }); p.pad(16, C, "strings", 0, 0.08, { each: 2, bright: 0.25, attack: 1.8 });
    p.tune(4, "A", [["piano", 1, 0.13, { send: 0.75 }]]); p.tune(20, "B", [["violin", 1, 0.08, { send: 0.75, bright: 0.3 }], ["piano", 1, 0.08, { send: 0.75 }]]); for (let b = 13; b < 19; b++) strike(p.mix, "bell", p.at(b, 1 + (b % 3)), p.note([1, 5, 9, 8, 4, 7][b - 13], 1), 0.05, { send: 0.9, pan: (b % 2) - 0.5 }); return p; } },

  "first-settlement": { title: "First Settlement", role: "Your base", make() {
    const p = new Piece({ bpm: 92, key: 53, mode: "major", bars: 40, tail: 7 }), A = p.progression("A"), B = p.progression("B");
    p.figure(0, [1, 4, 1, 5], "harp", 0, 0.12, { figure: [0, 2, 3, 2, 4, 3, 2, 1] }); p.pad(0, [1, 4, 1, 5], "analog", 0, 0.1);
    p.pad(4, A, "strings", 0, 0.12, { bright: 0.35 }); p.figure(4, A, "harp", 0, 0.11, { figure: [0, 2, 3, 2, 4, 3, 2, 1] }); p.bass(4, A, "basses", 0.18, { pattern: [[0, 2], [2, 2]] }); p.tune(4, "A", [["flute", 1, 0.2], ["piano", 0, 0.12]]); p.drums(4, 8, "k... ..x. ..x. ..x.", 0.22);
    p.pad(12, B, "strings", 0, 0.14); p.figure(12, B, "spiccato", 0, 0.09, { figure: [0, 2, 1, 2] }); p.bass(12, B, "basses", 0.2, { pattern: [[0, 1.5], [1.5, 0.5], [2, 2]] }); p.tune(12, "B", [["violin", 1, 0.17], ["horn", 0, 0.16]]); p.drums(12, 8, "K.x. ..x. k.x. ..x.", 0.24);
    p.pad(20, A, "strings", 0, 0.16, { bright: 0.5 }); p.pad(20, A, "horn", 0, 0.08); p.figure(20, A, "spiccato", 0, 0.11, { figure: [0, 2, 1, 2, 3, 2, 1, 2] }); p.figure(20, A, "harp", 1, 0.07); p.bass(20, A, "basses", 0.24, { pattern: [[0, 1.5], [1.5, 0.5], [2, 2]] }); p.tune(20, "A", [["strings", 1, 0.2, { bright: 0.6 }], ["horn", 0, 0.2]]); p.drums(20, 8, "T.x. ..x. t.x. t.x.", 0.3);
    p.pad(28, B, "strings", 0, 0.12, { bright: 0.3 }); p.figure(28, B, "harp", 0, 0.1, { figure: [0, 2, 3, 2, 4, 3, 2, 1] }); p.bass(28, B, "basses", 0.17); p.tune(28, "B", [["piano", 1, 0.16, { send: 0.5 }]]); p.pad(36, [1, 4, 5, 1], "strings", 0, 0.1, { bright: 0.25 }); p.figure(36, [1, 4, 5, 1], "harp", 0, 0.08); return p; } },

  "the-commanders-oath": { title: "The Commander's Oath", role: "Command Headquarters", make() {
    const p = new Piece({ bpm: 76, key: 48, mode: "minor", bars: 40, tail: 8 }), A = p.progression("A"), B = p.progression("B"), pulse = { figure: [0, 0, 2, 0, 1, 0, 2, 0], step: 0.5, bright: 0.25, len: 0.6 };
    p.figure(0, [1, 1, 6, 7], "pulse", -1, 0.13, pulse); p.pad(0, [1, 1, 6, 7], "analog", 0, 0.11);
    p.pad(4, A, "strings", 0, 0.13, { bright: 0.35 }); p.bass(4, A, "basses", 0.24); p.figure(4, A, "pulse", -1, 0.12, pulse); p.tune(4, "A", [["horn", 0, 0.3]]); p.drums(4, 8, "K... .... .... k.k.", 0.3);
    p.pad(12, B, "strings", 0, 0.14, { bright: 0.45 }); p.pad(12, B, "horn", -1, 0.09); p.bass(12, B, "basses", 0.24); p.figure(12, B, "pulse", -1, 0.12, { ...pulse, bright: 0.4 }); p.tune(12, "B", [["strings", 1, 0.17], ["violin", 1, 0.1]]); p.drums(12, 8, "K... ..s. k... s.s.", 0.32);
    p.pad(20, [1, 6, 3, 7], "analog", 0, 0.13, { each: 2 }); p.figure(20, [1, 1, 6, 6, 3, 3, 7, 7], "pulse", -1, 0.11, pulse); p.tune(20, "call", [["piano", 0, 0.17, { send: 0.6 }]]); p.pad(20, [1, 6, 3, 7], "choir", 0, 0.07, { each: 2, bright: 0.15 });
    p.pad(28, A, "strings", 0, 0.17, { bright: 0.5 }); p.pad(28, A, "brass", -1, 0.1, { bright: 0.3 }); p.bass(28, A, "basses", 0.28); p.figure(28, A, "spiccato", 0, 0.1, { figure: [0, 0, 2, 0, 1, 0, 2, 0] }); p.tune(28, "A", [["horn", 0, 0.28], ["brass", 0, 0.16, { bright: 0.4 }]]); p.drums(28, 8, "T... ..t. T... t.t.", 0.36); p.figure(36, [6, 7, 1, 1], "pulse", -1, 0.12, pulse); p.pad(36, [6, 7, 1, 1], "strings", 0, 0.12, { bright: 0.3 }); p.bass(36, [6, 7, 1, 1], "basses", 0.2); return p; } },

  "architects-of-tomorrow": { title: "Architects of Tomorrow", role: "Academy", make() {
    const p = new Piece({ bpm: 84, key: 50, mode: "lydian", bars: 36, tail: 8 }), A = p.progression("A"), B = p.progression("B"), f = { figure: [0, 2, 4, 3, 1, 3, 5, 4], step: 0.5 };
    p.figure(0, [1, 2, 1, 5], "celesta", 0, 0.1, { ...f, send: 0.6 }); p.pad(0, [1, 2, 1, 5], "analog", 0, 0.12); for (const [b, C] of [[4, A], [20, A]]) { p.figure(b, C, "celesta", 0, 0.08, { ...f, send: 0.6 }); p.pad(b, C, "strings", 0, 0.1, { bright: 0.3 }); p.bass(b, C, "basses", 0.15); }
    p.tune(4, "A", [["piano", 1, 0.16, { send: 0.5 }]]); p.pad(12, B, "strings", 0, 0.12); p.figure(12, B, "pulse", 0, 0.06, { ...f, bright: 0.35 }); p.bass(12, B, "basses", 0.17); p.tune(12, "B", [["flute", 1, 0.17], ["celesta", 1, 0.06]]); p.pad(20, A, "choir", 0, 0.07, { bright: 0.3 }); p.figure(20, A, "pulse", -1, 0.07, { figure: [0, 2, 1, 2], bright: 0.3 }); p.tune(20, "A", [["violin", 1, 0.13], ["horn", 0, 0.12]]); p.drums(20, 8, "..x. ..x. ..x. ..xx", 0.2);
    p.figure(28, [4, 5, 1, 1, 4, 5, 1, 1], "celesta", 0, 0.08, { ...f, send: 0.7 }); p.pad(28, [4, 5, 1, 1, 4, 5, 1, 1], "analog", 0, 0.12); p.tune(28, "call", [["piano", 1, 0.12, { send: 0.7 }]]); return p; } },

  "forged-in-steel": { title: "Forged in Steel", role: "Armory", make() {
    const p = new Piece({ bpm: 88, key: 45, mode: "minor", bars: 36, tail: 6 }), A = p.progression("A"), G = [1, 1, 6, 7, 1, 1, 3, 7], hit = "T..t ..T. ..t. T.t."; const steel = (b, n, g) => { for (let i = 0; i < n; i++) for (const [q, m, k] of [[1, 24, 1], [2.5, 31, 0.5], [3.5, 26, 0.7]]) strike(p.mix, "anvil", p.at(b + i, q), p.key + m, g * k, { send: 0.45, pan: q % 2 ? 0.45 : -0.45 }); };
    steel(0, 4, 0.12); p.drums(0, 4, hit, 0.4); p.figure(0, G.slice(0, 4), "pulse", -1, 0.16, { figure: [0, 0, null, 0, 0, null, 2, 0], bright: 0.4, len: 0.5 });
    for (const [b, g] of [[4, 1], [20, 1.15]]) { steel(b, 8, 0.12); p.drums(b, 8, hit, 0.44 * g); p.figure(b, A, "pulse", -1, 0.15, { figure: [0, 0, null, 0, 0, null, 2, 0], bright: 0.45, len: 0.5 }); p.bass(b, A, "basses", 0.24); p.pad(b, A, "horn", 0, 0.08 * g); } p.tune(4, "A", [["horn", 0, 0.24], ["brass", -1, 0.14, { bright: 0.35 }]]);
    p.drums(12, 8, "T... .... t... ....", 0.4); steel(12, 8, 0.08); p.pad(12, G, "analog", 0, 0.14); p.figure(12, G, "spiccato", 0, 0.08, { figure: [0, 0, 1, 0, 2, 0, 1, 0] }); p.bass(12, G, "basses", 0.2); p.tune(20, "A", [["brass", 0, 0.26, { bright: 0.6 }], ["strings", 0, 0.14]]); p.figure(20, A, "spiccato", 0, 0.1, { figure: [0, 0, 1, 0, 2, 0, 1, 0] }); p.drums(28, 8, "T..t .... ..t. ....", 0.36); steel(28, 8, 0.08); p.figure(28, G, "pulse", -1, 0.13, { figure: [0, null, null, 0, 0, null, 2, null], bright: 0.3, len: 0.5 }); p.pad(28, G, "analog", 0, 0.1); return p; } },

  "the-living-economy": { title: "The Living Economy", role: "Marketplace", make() {
    const p = new Piece({ bpm: 96, key: 52, mode: "dorian", bars: 40, tail: 7 }), G = [1, 4, 7, 1, 3, 4, 7, 1], f = { figure: [0, null, 2, 3, null, 2, 4, 2], step: 0.5, len: 0.7 };
    for (let b = 0; b < 40; b += 8) { p.pad(b, G, "analog", 0, 0.13); p.figure(b, G, "pulse", 0, b % 16 ? 0.09 : 0.07, { ...f, bright: b % 16 ? 0.5 : 0.3 }); if (b) { p.bass(b, G, "sub", 0.22, { pattern: [[0, 1], [1.5, 0.5], [2.5, 1]] }); p.drums(b, 8, "..x. ..x. ..x. .xx.", 0.22); p.drums(b, 8, "B... .... .... ....", 0.12); } } p.tune(8, "call", [["celesta", 1, 0.1, { send: 0.6 }]]); p.figure(16, G, "celesta", 1, 0.05, { figure: [4, null, null, 3, null, 2, null, null], send: 0.7 }); p.tune(24, "B", [["flute", 0, 0.16], ["celesta", 1, 0.05]]); p.pad(24, p.progression("B"), "strings", 0, 0.05); return p; } },

  "gathering-storm": { title: "Gathering Storm", role: "War Room", make() {
    const p = new Piece({ bpm: 80, key: 47, mode: "phrygian", bars: 36, tail: 7 }), D = [1, 1, 2, 1, 1, 6, 7, 1], os = { figure: [0, 0, 1, 0, 0, 2, 1, 0], step: 0.5 };
    sing(p.mix, "sub", 0, p.note(1, -1), p.barLength * 8, 0.24, { attack: 2 }); p.pad(0, [1, 1, 2, 1], "basses", 0, 0.14); p.drums(0, 4, "T... .... .... ..t.", 0.32); for (const [b, g] of [[4, 0.8], [12, 1], [20, 1.25]]) { p.figure(b, D, "spiccato", 0, 0.09 * g, os); p.pad(b, D, "strings", 0, 0.09 * g, { bright: 0.25 * g }); p.bass(b, D, "basses", 0.22 * g); p.drums(b, 8, b === 20 ? "T..s s.t. T.ss s.t." : b === 12 ? "T... s.t. ...s s.t." : "T... ..t. .... t...", 0.36 * g); }
    p.tune(12, "call", [["horn", 0, 0.2, { bright: 0.3 }]]); p.tune(20, "call", [["brass", 0, 0.17, { bright: 0.45 }], ["horn", 0, 0.16]]); p.pad(20, D, "choir", -1, 0.1, { bright: 0.2 }); riser(p.mix, p.at(26), p.barLength * 2, 0.07); p.pad(28, [1, 2, 1, 1], "analog", 0, 0.14, { each: 2 }); p.drums(28, 8, "T... .... .... ..t.", 0.3); p.figure(28, D, "spiccato", 0, 0.06, os); return p; } },

  "worlds-at-war": { title: "Worlds at War", role: "Battle", make() {
    const p = new Piece({ bpm: 126, key: 50, mode: "minor", bars: 56, tail: 6 }), A = p.progression("A"), B = p.progression("B"), run = { figure: [0, 0, 2, 0, 0, 3, 2, 0, 0, 2, 0, 0, 3, 0, 2, 1], step: 0.25, len: 0.8, accent: 4 }, big = "T.tt T.t. T.tt TtT.", snap = "S..s ..S. s.S. .sss";
    p.drums(0, 4, "T... T... T.t. TtTt", 0.5); p.figure(0, [1, 1, 6, 7], "spiccato", 0, 0.13, run); p.bass(0, [1, 1, 6, 7], "basses", 0.28); riser(p.mix, p.at(2), p.barLength * 2, 0.1);
    for (const [b, C, g] of [[4, A, 0.9], [12, B, 1], [28, A, 1.1], [36, B, 1.15], [44, A, 1.25]]) { p.figure(b, C, "spiccato", 0, 0.12 * g, run); p.bass(b, C, "basses", 0.27 * g, { pattern: [[0, 1.5], [1.5, 1], [2.5, 1.5]] }); p.bass(b, C, "sub", 0.12, { pattern: [[0, 1.5], [1.5, 1], [2.5, 1.5]] }); p.drums(b, 8, big, 0.46 * g); if (b > 4) p.drums(b, 8, snap, 0.42 * g); p.pad(b, C, "strings", 0, 0.09 * g, { bright: 0.5 }); cymbal(p.mix, p.at(b), 0.26 * g); p.drums(b, 1, "B", 0.5, { step: 4 }); }
    p.tune(4, "A", [["horn", 0, 0.3, { bright: 0.7 }]]); p.tune(12, "B", [["strings", 1, 0.26, { bright: 0.75 }], ["horn", 0, 0.2]]);
    p.drums(20, 8, "T... .... t... ....", 0.45); p.pad(20, [1, 6, 4, 5], "choir", 0, 0.16, { each: 2, bright: 0.5 }); p.pad(20, [1, 6, 4, 5], "analog", 0, 0.14, { each: 2 }); p.tune(20, "call", [["horn", 0, 0.2]]); p.figure(24, [4, 4, 5, 5], "spiccato", 0, 0.1, run); p.roll(27, 4, 0.5);
    p.tune(28, "A", [["brass", 0, 0.3, { bright: 0.8 }], ["strings", 1, 0.2, { bright: 0.7 }]]); p.tune(36, "B", [["brass", 0, 0.26, { bright: 0.75 }], ["strings", 1, 0.24, { bright: 0.8 }]]); p.pad(36, B, "choir", 0, 0.12, { bright: 0.7 }); p.pad(44, A, "choir", 0, 0.18, { bright: 0.85 }); p.tune(44, "A", [["brass", 0, 0.34, { bright: 0.9 }], ["horn", 0, 0.26], ["strings", 1, 0.28, { bright: 0.85 }]]); p.drums(52, 4, "T... .... t... ....", 0.5); p.pad(52, [1, 6, 7, 1], "strings", 0, 0.14); p.bass(52, [1, 6, 7, 1], "basses", 0.28); p.figure(52, [1, 6, 7, 1], "spiccato", 0, 0.09, run); return p; } },

  "hold-the-line": { title: "Hold the Line", role: "Defending", make() {
    const p = new Piece({ bpm: 104, key: 48, mode: "minor", bars: 44, tail: 6 }), A = p.progression("A"), B = p.progression("B"), os = { figure: [0, 0, 2, 0, 1, 0, 2, 0], step: 0.5 }, march = "S..s S.ss S..s Ssss";
    p.drums(0, 4, march, 0.26); p.bass(0, [1, 1, 6, 5], "basses", 0.26, { pattern: [[0, 1], [1, 1], [2, 1], [3, 1]] }); for (const [b, C, g] of [[4, A, 0.9], [12, B, 1], [28, A, 1.2], [36, A, 1]]) { p.figure(b, C, "spiccato", 0, 0.11 * g, os); p.bass(b, C, "basses", 0.27 * g, { pattern: [[0, 1], [1, 1], [2, 1], [3, 1]] }); p.pad(b, C, "strings", 0, 0.11 * g, { bright: 0.4 }); p.drums(b, 8, march, 0.3 * g); p.drums(b, 8, "T... ..t. T... t...", 0.4 * g); }
    p.tune(4, "A", [["horn", 0, 0.3]]); p.tune(12, "B", [["horn", 0, 0.22], ["strings", 1, 0.2]]); p.pad(20, [6, 3, 7, 5], "brass", -1, 0.17, { each: 2, bright: 0.45 }); p.pad(20, [6, 3, 7, 5], "strings", 0, 0.14, { each: 2 }); p.drums(20, 8, "T... .... T... ..tt", 0.42); p.tune(28, "A", [["brass", 0, 0.28, { bright: 0.65 }], ["strings", 1, 0.22]]); p.pad(28, A, "choir", 0, 0.13, { bright: 0.6 }); p.tune(36, "call", [["horn", 0, 0.24]]); return p; } },

  "against-all-odds": { title: "Against All Odds", role: "Battle, second piece", make() {
    const p = new Piece({ bpm: 138, key: 45, mode: "harmonic", bars: 56, tail: 6 }), A = p.progression("A"), B = p.progression("B"), saw = { figure: [0, 1, 0, 2, 0, 1, 0, 3, 0, 1, 0, 2, 1, 0, 2, 1], step: 0.25, len: 0.7, accent: 3 }, hit = "T..T ..T. T..T ..tt";
    p.figure(0, [1, 1, 1, 1], "spiccato", 0, 0.1, saw); p.drums(0, 4, "T... .... ..T. ....", 0.45); sing(p.mix, "sub", 0, p.note(1, -1), p.barLength * 4, 0.2);
    for (const [b, C, g] of [[4, A, 0.85], [12, A, 1], [28, B, 1.05], [36, A, 1.25], [44, A, 1.15]]) { p.figure(b, C, "spiccato", 0, 0.12 * g, saw); p.bass(b, C, "basses", 0.26 * g, { pattern: [[0, 1.5], [1.5, 1.5], [3, 1]] }); p.drums(b, 8, hit, 0.44 * g); p.pad(b, C, "strings", 0, 0.08 * g, { bright: 0.5 }); if (b > 4) p.drums(b, 8, "..s. S... ..s. S.ss", 0.36 * g); cymbal(p.mix, p.at(b), 0.22 * g); }
    p.tune(4, "call", [["horn", 0, 0.28, { bright: 0.5 }]]); p.tune(12, "A", [["horn", 0, 0.28, { bright: 0.65 }], ["strings", 1, 0.18]]);
    p.pad(20, [6, 4, 1, 5], "choir", 0, 0.17, { each: 2, bright: 0.45 }); p.pad(20, [6, 4, 1, 5], "strings", 0, 0.12, { each: 2, bright: 0.3 }); p.tune(20, "call", [["violin", 1, 0.17]]); p.drums(20, 8, "T... .... .... t...", 0.4); p.roll(27, 4, 0.5);
    p.tune(28, "B", [["strings", 1, 0.25, { bright: 0.8 }], ["brass", 0, 0.2, { bright: 0.6 }]]); p.tune(36, "A", [["brass", 0, 0.34, { bright: 0.9 }], ["strings", 1, 0.26, { bright: 0.85 }]]); p.pad(36, A, "choir", 0, 0.17, { bright: 0.85 }); p.tune(44, "A", [["horn", 0, 0.28, { bright: 0.7 }]]); p.pad(44, A, "brass", -1, 0.13, { bright: 0.5 });
    p.figure(52, [6, 7, 1, 1], "spiccato", 0, 0.09, saw); p.bass(52, [6, 7, 1, 1], "basses", 0.26); p.drums(52, 4, "T... .... t... ....", 0.45); return p; } },

  "rise-of-a-civilization": { title: "Rise of a Civilization", role: "Victory", make() {
    const p = new Piece({ bpm: 96, key: 50, mode: "major", bars: 14, tail: 8 }), A = p.progression("A");
    p.roll(0, 4, 0.5); p.pad(0, [5], "brass", 0, 0.16, { bright: 0.5 }); cymbal(p.mix, p.at(1), 0.32); p.drums(1, 1, "B", 0.7, { step: 4 }); p.pad(1, A, "strings", 0, 0.2, { bright: 0.65 }); p.pad(1, A, "choir", 0, 0.19, { bright: 0.8 }); p.pad(1, A, "brass", -1, 0.13, { bright: 0.45 }); p.bass(1, A, "basses", 0.32); p.figure(1, A, "spiccato", 0, 0.11, { figure: [0, 2, 1, 2, 3, 2, 1, 2] }); p.tune(1, "A", [["brass", 0, 0.34, { bright: 0.85 }], ["strings", 1, 0.28, { bright: 0.75 }], ["horn", 0, 0.2]]); p.drums(1, 8, "T.t. ..t. T.t. t.tt", 0.45); p.roll(8, 4, 0.45); p.pad(9, [4, 5, 1], "strings", 0, 0.2, { bright: 0.6 }); p.pad(9, [4, 5, 1], "choir", 0, 0.2, { bright: 0.8 }); p.pad(9, [4, 5, 1], "brass", 0, 0.18, { bright: 0.7 }); p.bass(9, [4, 5, 1], "basses", 0.32); cymbal(p.mix, p.at(11), 0.34); p.drums(11, 1, "T", 0.8, { step: 4 }); p.pad(12, [1], "strings", 0, 0.12, { each: 2 }); return p; } },

  "what-remains": { title: "What Remains", role: "Defeat", make() {
    const p = new Piece({ bpm: 60, key: 50, mode: "minor", bars: 13, tail: 9 }), A = p.progression("A");
    p.drums(0, 1, "B", 0.4, { step: 4 }); p.pad(0, [1], "strings", -1, 0.13, { bright: 0.2 }); p.pad(1, A, "strings", 0, 0.12, { bright: 0.25 }); p.bass(1, A, "basses", 0.2); p.tune(1, "A", [["piano", 1, 0.17, { send: 0.6 }], ["violin", 1, 0.09, { bright: 0.3, send: 0.6 }]]); p.pad(9, [6, 7], "strings", 0, 0.15, { bright: 0.4 }); p.pad(9, [6, 7], "horn", 0, 0.1); p.bass(9, [6, 7], "basses", 0.22); for (const [n, g] of [[p.key, 0.13], [p.key + 4, 0.11], [p.key + 7, 0.11], [p.key + 12, 0.1]]) sing(p.mix, "strings", p.at(11), n, p.barLength * 2, g, { bright: 0.4, send: 0.5 }); return p; } },

  "beyond-the-horizon": { title: "Beyond the Horizon", role: "A chapter completed", make() {
    const p = new Piece({ bpm: 80, key: 53, mode: "major", bars: 22, tail: 8 }), A = p.progression("A"), B = p.progression("B");
    p.pad(0, [1, 4], "strings", 0, 0.12, { bright: 0.3 }); p.figure(0, [1, 4], "harp", 0, 0.11); p.pad(2, B, "strings", 0, 0.14, { bright: 0.4 }); p.figure(2, B, "harp", 0, 0.11); p.bass(2, B, "basses", 0.2); p.tune(2, "B", [["horn", 0, 0.24], ["flute", 1, 0.1]]); p.roll(9, 4, 0.35); cymbal(p.mix, p.at(10), 0.2); p.pad(10, A, "strings", 0, 0.19, { bright: 0.6 }); p.pad(10, A, "choir", 0, 0.15, { bright: 0.65 }); p.bass(10, A, "basses", 0.28); p.figure(10, A, "harp", 0, 0.1); p.tune(10, "A", [["strings", 1, 0.26, { bright: 0.7 }], ["horn", 0, 0.24]]); p.drums(10, 8, "K... .... k... ..k.", 0.36); p.pad(18, [4, 5, 1, 1], "strings", 0, 0.14, { bright: 0.4 }); p.bass(18, [4, 5, 1, 1], "basses", 0.2); strike(p.mix, "celesta", p.at(20), p.note(8, 1), 0.13, { send: 0.8 }); return p; } },
};

/** The five doctrines share key and tempo, so moving between them is a change of character, not of place. */
const doctrine = (title, mode, play) => ({ title, role: "Doctrine", make() { const p = new Piece({ bpm: 72, key: 50, mode, bars: 16, tail: 7 }); play(p, p.progression("A")); return p; } });
const twice = (p, f) => { f(0); f(8); };
Object.assign(PIECES, {
  "oath-sentinel": doctrine("Choose Your Destiny: Sentinel", "dorian", (p, A) => twice(p, (b) => { p.pad(b, A, "horn", 0, 0.12); p.pad(b, A, "strings", -1, 0.1, { bright: 0.3 }); p.bass(b, A, "basses", 0.28); p.tune(b, "A", [["brass", 0, b ? 0.24 : 0.18, { bright: 0.35 }], ["horn", 0, 0.24]]); p.drums(b, 8, "T... .... t... ....", 0.36); })),
  "oath-phantom": doctrine("Choose Your Destiny: Phantom", "dorian", (p, A) => twice(p, (b) => { p.pad(b, A, "analog", 0, 0.16); p.bass(b, A, "sub", 0.16); wind(p.mix, p.at(b), p.barLength * 8, 0.04, 500, 3000, 0.08); p.tune(b, "A", [["celesta", 1, 0.12, { send: 0.85 }], ["flute", 0, b ? 0.1 : 0.05, { send: 0.7 }]]); p.figure(b, A, "pulse", 1, 0.03, { figure: [0, null, null, 2, null, 1, null, null], bright: 0.2, send: 0.7 }); if (b) p.pad(b, A, "choir", 0, 0.06, { bright: 0.1 }); })),
  "oath-reaper": doctrine("Choose Your Destiny: Reaper", "minor", (p, A) => twice(p, (b) => { p.figure(b, A, "spiccato", -1, 0.15, { figure: [0, 0, 2, 0, 0, 1, 0, 2], step: 0.25 }); p.bass(b, A, "basses", 0.3, { pattern: [[0, 1.5], [1.5, 1], [2.5, 1.5]] }); p.tune(b, "A", [["brass", -1, 0.28, { bright: 0.6 }], ["horn", 0, 0.2]]); p.drums(b, 8, b ? "T.tt ..T. T.t. TtTt" : "T..t ..T. ..t. T.t.", 0.44); })),
  "oath-architect": doctrine("Choose Your Destiny: Architect", "lydian", (p, A) => twice(p, (b) => { p.figure(b, A, "pulse", 0, 0.09, { figure: [0, 2, 3, 1, 4, 2, 3, 5], step: 0.25, bright: 0.35, len: 0.7 }); p.figure(b, A, "celesta", 1, 0.05, { figure: [0, null, 2, null, 1, null, 3, null] }); p.pad(b, A, "strings", 0, 0.1, { bright: 0.3 }); p.bass(b, A, "basses", 0.18); p.tune(b, "A", [["piano", 1, 0.17, { send: 0.45 }], ...(b ? [["violin", 1, 0.09]] : [])]); p.drums(b, 8, "x... x.x. x... x.xx", 0.2); })),
  "oath-diplomat": doctrine("Choose Your Destiny: Diplomat", "major", (p, A) => twice(p, (b) => { p.pad(b, A, "strings", 0, 0.14, { bright: 0.4 }); p.figure(b, A, "harp", 0, 0.12); p.bass(b, A, "basses", 0.2); p.tune(b, "A", [["violin", 1, 0.17], ["horn", 0, b ? 0.18 : 0.08], ["flute", 1, 0.07]]); if (b) p.pad(b, A, "choir", 0, 0.08, { bright: 0.4 }); })),
});
export { PIECES };

// ── Places: quiet beds that play under the music ─────────────────────────────────────────────────────────────────
const bed = (role, seconds, play) => ({ role, seconds, make() { const m = new Mix(seconds + 1); play(m, seconds); return { mix: m, out: seconds - 5 }; } });
const hum = (m, n, f, g) => { for (const [k, a] of [[0, 1], [12, 0.35], [19, 0.18]]) sing(m, "sub", 0, f + k, n, g * a, { attack: 3, release: 0.5, swell: 0, send: 0.1 }); };
export const BEDS = {
  space: bed("Deep space", 40, (m, n) => { hum(m, n, 26, 0.3); wind(m, 0, n, 0.12, 60, 420, 0.05); sing(m, "analog", 4, 50, 16, 0.05, { send: 0.9, bright: 0.1 }); sing(m, "analog", 20, 57, 14, 0.04, { send: 0.9, bright: 0.1 }); }),
  plains: bed("Wind over open land", 40, (m, n) => { wind(m, 0, n, 0.3, 220, 1300, 0.09); wind(m, 0, n, 0.12, 1500, 5200, 0.14); }),
  tundra: bed("Cold wind", 40, (m, n) => { wind(m, 0, n, 0.3, 500, 1700, 0.12); wind(m, 0, n, 0.2, 900, 1300, 0.2); wind(m, 0, n, 0.09, 3500, 9000, 0.17); }),
  water: bed("Water", 40, (m, n) => { wind(m, 0, n, 0.1, 100, 600, 0.05); for (let t = 0; t < n - 7; t += 5.2) noise(m, t + rnd(), 6.5, 0.26, { lo: 250, hi: 3800, stereo: true, shape: (u) => Math.sin(Math.PI * u ** 0.6) ** 2, sweep: (u) => 700 + 2900 * Math.sin(Math.PI * u) }); }),
  heat: bed("Dry heat and far rumble", 40, (m, n) => { wind(m, 0, n, 0.28, 130, 700, 0.06); wind(m, 0, n, 0.05, 2500, 6000, 0.2); for (const t of [6, 17, 29]) noise(m, t, 6, 0.4, { lo: 30, hi: 120, stereo: true, shape: (u) => Math.sin(Math.PI * u) ** 2 }); }),
  settlement: bed("Your settlement at work", 40, (m, n) => { hum(m, n, 33, 0.22); wind(m, 0, n, 0.08, 200, 900, 0.06); for (let t = 1; t < n - 2; t += 2.4) noise(m, t, 0.5, 0.1, { lo: 300, hi: 1400, pan: -0.5, shape: (u) => Math.sin(Math.PI * u) }); for (let t = 3; t < n - 3; t += 4 + rnd() * 4) strike(m, "anvil", t, 74 + Math.floor(rnd() * 5), 0.025, { send: 0.9, pan: rnd() * 1.6 - 0.8 }); }),
  headquarters: bed("Command room", 40, (m, n) => { hum(m, n, 31, 0.2); wind(m, 0, n, 0.09, 300, 1800, 0.02); for (let t = 3; t < n - 3; t += 5 + rnd() * 6) for (let i = 0; i < 3; i++) sing(m, "sub", t + i * 0.09, [86, 91, 88][i], 0.05, 0.012, { attack: 0.01, release: 0.05, send: 0.8, pan: 0.5 }); }),
  workshop: bed("Workshop", 40, (m, n) => { hum(m, n, 28, 0.24); wind(m, 0, n, 0.1, 150, 700, 0.03); for (let t = 1; t < n - 2; t += 3.1) { drum(m, t, 0.12, { from: 80, to: 46, dur: 0.5, skin: 0.4, bright: 700 }); noise(m, t + 0.8, 0.9, 0.07, { lo: 2500, hi: 8000, pan: 0.5, shape: (u) => Math.sin(Math.PI * u) ** 2 }); } for (let t = 5; t < n - 3; t += 6 + rnd() * 4) strike(m, "anvil", t, 69 + Math.floor(rnd() * 7), 0.05, { send: 0.9, pan: rnd() - 0.5 }); }),
  front: bed("Distant guns", 40, (m, n) => { wind(m, 0, n, 0.2, 90, 600, 0.07); for (let t = 2; t < n - 5; t += 2.5 + rnd() * 5) drum(m, t, 0.12 + rnd() * 0.14, { from: 62, to: 36, dur: 2.2, skin: 0.5, bright: 320, pan: rnd() * 1.6 - 0.8, send: 0.9, drop: 9 }); }),
};

// ── Effects: short, soft and in the key of the theme ─────────────────────────────────────────────────────────────
const fx = (role, group, seconds, play) => ({ role, group, make() { const m = new Mix(seconds); play(m); return { mix: m, out: seconds }; } });
const D = (n) => 62 + n;
const chime = (m, notes, gap, g, kind = "celesta", o = {}) => notes.forEach((n, i) => strike(m, kind, 0.01 + i * gap, D(n), g, { send: 0.45, decay: 0.5, ...o }));
export const EFFECTS = {
  select: fx("Menu choice", "interface", 0.35, (m) => { strike(m, "celesta", 0.005, D(12), 0.14, { decay: 0.16, send: 0.15 }); noise(m, 0.002, 0.025, 0.06, { lo: 1500, hi: 6000, send: 0.05 }); }),
  open: fx("A place opens", "interface", 1.1, (m) => { noise(m, 0, 0.5, 0.12, { lo: 250, hi: 1500, stereo: true, shape: (u) => Math.sin(Math.PI * u) ** 2, sweep: (u) => 500 + 2500 * u }); sing(m, "horn", 0.08, D(-12), 0.35, 0.12, { attack: 0.08, bright: 0.2 }); sing(m, "horn", 0.08, D(-5), 0.35, 0.09, { attack: 0.08, bright: 0.2 }); }),
  close: fx("A place closes", "interface", 0.7, (m) => { noise(m, 0, 0.4, 0.1, { lo: 200, hi: 1500, stereo: true, shape: (u) => Math.sin(Math.PI * u) ** 2, sweep: (u) => 2600 - 2100 * u }); strike(m, "harp", 0.04, D(-12), 0.09, { decay: 0.4 }); }),
  territory: fx("A territory is chosen", "interface", 0.8, (m) => { strike(m, "harp", 0.005, D(0), 0.13, { decay: 0.45 }); strike(m, "harp", 0.06, D(7), 0.1, { decay: 0.45 }); }),
  collect: fx("Resources collected", "resources", 1.3, (m) => { chime(m, [0, 7, 12, 14], 0.06, 0.13, "harp"); noise(m, 0.02, 0.35, 0.05, { lo: 1800, hi: 7000 }); }),
  construction: fx("Construction started", "construction", 1.4, (m) => { drum(m, 0, 0.35, { from: 105, to: 55, dur: 0.5, skin: 0.5 }); strike(m, "anvil", 0.02, D(12), 0.1, { send: 0.5 }); strike(m, "anvil", 0.32, D(19), 0.07, { send: 0.5 }); }),
  built: fx("Construction finished", "construction", 2.6, (m) => { drum(m, 0, 0.3, { from: 90, to: 50, dur: 0.7 }); for (const [t, n] of [[0, 0], [0.14, 2], [0.28, 7]]) sing(m, "horn", t, D(n), t === 0.28 ? 1.1 : 0.14, 0.2, { attack: 0.03, bright: 0.45 }); strike(m, "celesta", 0.3, D(19), 0.1, { send: 0.6 }); }),
  officer: fx("An officer joins", "officers", 2.8, (m) => { for (const n of [-12, -5, 0]) sing(m, "horn", 0.02, D(n), 1.2, 0.15, { attack: 0.06, bright: 0.4 }); strike(m, "timpani", 0, D(-24), 0.3); chime(m, [12, 14, 19], 0.13, 0.08); }),
  oath: fx("A doctrine is sworn", "officers", 5, (m) => { drum(m, 0, 0.4, { from: 74, to: 36, dur: 2.4, skin: 0.1 }); for (const [t, n, d] of [[0.05, 0, 0.42], [0.47, 2, 0.16], [0.63, 7, 2]]) { sing(m, "horn", t, D(n), d, 0.26, { attack: 0.04, bright: 0.5 }); sing(m, "strings", t, D(n + 12), d, 0.12, { attack: 0.08, bright: 0.5 }); } for (const n of [-12, -5, 0, 4]) sing(m, "choir", 0.63, D(n), 2, 0.1, { attack: 0.3, bright: 0.6 }); }),
  lesson: fx("A lesson is passed", "officers", 2.2, (m) => { chime(m, [0, 2, 7, 14], 0.11, 0.13, "celesta", { decay: 0.8 }); }),
  equip: fx("Equipment changed", "officers", 0.9, (m) => { strike(m, "anvil", 0.01, D(5), 0.1, { decay: 0.4 }); noise(m, 0.11, 0.06, 0.16, { lo: 600, hi: 4000 }); drum(m, 0.11, 0.2, { from: 120, to: 70, dur: 0.22, skin: 0.3 }); }),
  chapter: fx("Chapter complete", "interface", 4.2, (m) => { for (const [t, n, d] of [[0, 0, 0.32], [0.32, 2, 0.12], [0.44, 7, 0.5], [0.94, 12, 1.4]]) sing(m, "horn", t, D(n), d, 0.22, { attack: 0.03, bright: 0.5 }); for (const n of [-12, 0, 4, 7]) sing(m, "strings", 0.94, D(n), 1.5, 0.11, { attack: 0.15 }); chime(m, [12, 16, 19, 24], 0.1, 0.05); }),
  threat: fx("You are being attacked", "combat", 3.2, (m) => { for (const t of [0, 0.7]) { drum(m, t, 0.5, { from: 125, to: 52, dur: 1, skin: 0.5 }); sing(m, "horn", t + 0.02, D(-12), 0.45, 0.24, { attack: 0.04, bright: 0.5 }); sing(m, "horn", t + 0.02, D(-11), 0.45, 0.15, { attack: 0.04, bright: 0.4 }); } }),
  notice: fx("Something happened", "interface", 1.3, (m) => { chime(m, [7, 12], 0.1, 0.1); }),
  confirmed: fx("Confirmed by the server", "resources", 2, (m) => { chime(m, [0, 4, 7, 12], 0.08, 0.12, "celesta", { decay: 0.7 }); sing(m, "strings", 0.1, D(-12), 0.6, 0.07); }),
  rejected: fx("Not possible", "interface", 0.8, (m) => { sing(m, "basses", 0.005, D(-17), 0.12, 0.16, { attack: 0.02, release: 0.12 }); sing(m, "basses", 0.15, D(-18), 0.2, 0.15, { attack: 0.02, release: 0.16 }); }),
  impact: fx("A strike lands", "combat", 2.6, (m) => { drum(m, 0, 0.6, { from: 95, to: 34, dur: 1.8, skin: 0.5, bright: 900, drop: 14 }); noise(m, 0, 1.5, 0.22, { lo: 60, hi: 1500, stereo: true, shape: (u) => Math.min(1, u * 60) * (1 - u) ** 3, sweep: (u) => 2400 - 2000 * u }); }),
  swing: fx("The battle turns", "combat", 1.8, (m) => { taiko(m, 0, 0.4); taiko(m, 0.16, 0.5); cymbal(m, 0.16, 0.1); }),
  resolve: fx("The battle is decided", "combat", 3, (m) => { boom(m, 0, 0.5); for (const n of [-24, -12, -5]) sing(m, "horn", 0.02, D(n), 1.1, 0.16, { attack: 0.05, bright: 0.35 }); }),
  launch: fx("An attack is launched", "combat", 3.4, (m) => { taiko(m, 0, 0.5); noise(m, 0.02, 2.2, 0.32, { lo: 70, hi: 1800, stereo: true, shape: (u) => Math.min(1, u * 9) * (1 - u) ** 1.6, sweep: (u) => 500 + 3200 * u }); }),
};
export const seedOf = (id) => { let h = 7; for (const c of id) h = (h * 31 + c.charCodeAt(0)) % 100000; srand(h + 1); };
