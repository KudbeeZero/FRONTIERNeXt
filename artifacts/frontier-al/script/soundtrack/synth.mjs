// A small orchestra in code. Every sound is computed here: no samples, no recordings, no downloads.
export const SR = 44100;
const TAU = Math.PI * 2, N = 4096;
let seed = 1; export const srand = (s) => { seed = (s * 48271) % 2147483647 || 7; };
export const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const spread = (a) => (rnd() * 2 - 1) * a;
export const hz = (midi) => 440 * 2 ** ((midi - 69) / 12);

/** A stereo mix with its own send to the hall. */
export class Mix {
  constructor(seconds) { this.n = Math.ceil(seconds * SR); this.L = new Float32Array(this.n); this.R = new Float32Array(this.n); this.sL = new Float32Array(this.n); this.sR = new Float32Array(this.n); }
}

/** One period with the given harmonic levels; harmonics above the hearing range are left out, so nothing aliases. */
function table(freq, level) {
  const t = new Float32Array(N + 1), top = Math.min(90, Math.floor(17000 / freq));
  for (let h = 1; h <= top; h++) { const a = level(h, h * freq); if (Math.abs(a) < 1e-4) continue; const ph = ((h * h * 0.618) % 1) * TAU, w = (TAU * h) / N; let s = Math.sin(ph), c = Math.cos(ph); const ds = Math.sin(w), dc = Math.cos(w); for (let i = 0; i < N; i++) { t[i] += a * s; const q = s * dc + c * ds; c = c * dc - s * ds; s = q; } }
  let p = 0; for (let i = 0; i < N; i++) p += t[i] * t[i]; p = 1 / Math.sqrt(p / N || 1); for (let i = 0; i < N; i++) t[i] *= p; t[N] = t[0]; return t;
}
const tables = new Map();
const cached = (key, make) => { if (!tables.has(key)) tables.set(key, make()); return tables.get(key); };
const bump = (f, c, w, g) => g * Math.exp(-(((f - c) / w) ** 2));
const lowpass = (f, c, s = 2) => 1 / (1 + (f / c) ** s);

/** dark and bright spectra: a note moves between them as it swells, the way a bowed or blown instrument does. */
const VOICES = {
  strings: { n: 6, detune: 9, vib: 7, rate: 5.4, width: 0.75, attack: 0.35, release: 0.7, noise: 0.012, dark: (h, f) => (1 / h) * lowpass(f, 1300, 3) * (1 + bump(f, 480, 160, 0.7)), bright: (h, f) => (1 / h) * lowpass(f, 4200, 3) * (1 + bump(f, 480, 160, 0.6) + bump(f, 2700, 700, 0.9)) },
  basses: { n: 4, detune: 6, vib: 4, rate: 4.6, width: 0.35, attack: 0.3, release: 0.6, noise: 0.008, dark: (h, f) => (1 / h) * lowpass(f, 420, 3), bright: (h, f) => (1 / h) * lowpass(f, 1500, 3) },
  spiccato: { n: 4, detune: 8, vib: 0, rate: 5, width: 0.6, attack: 0.012, release: 0.16, noise: 0.05, dark: (h, f) => (1 / h) * lowpass(f, 1500, 3), bright: (h, f) => (1 / h) * lowpass(f, 5200, 3) * (1 + bump(f, 2800, 800, 0.8)) },
  violin: { n: 2, detune: 4, vib: 15, rate: 5.7, width: 0.25, attack: 0.16, release: 0.5, noise: 0.014, dark: (h, f) => (1 / h) * lowpass(f, 2000, 3) * (1 + bump(f, 520, 140, 0.8)), bright: (h, f) => (1 / h) * lowpass(f, 5600, 3) * (1 + bump(f, 2900, 800, 1.1)) },
  horn: { n: 3, detune: 4, vib: 3, rate: 4.8, width: 0.4, attack: 0.1, release: 0.38, noise: 0.004, dark: (h, f) => h ** -1.5 * lowpass(f, 620, 3), bright: (h, f) => h ** -0.75 * lowpass(f, 1900, 4) * (1 + bump(f, 460, 170, 0.8)) },
  brass: { n: 4, detune: 5, vib: 4, rate: 5, width: 0.6, attack: 0.06, release: 0.3, noise: 0.006, dark: (h, f) => h ** -1.3 * lowpass(f, 800, 3), bright: (h, f) => h ** -0.5 * lowpass(f, 3400, 4) * (1 + bump(f, 1250, 450, 0.9)) },
  choir: { n: 9, detune: 15, vib: 12, rate: 5.1, width: 0.95, attack: 0.7, release: 1.2, noise: 0.03, dark: (h, f) => h ** -0.7 * (0.16 + bump(f, 340, 110, 1.4) + bump(f, 760, 140, 0.35) + bump(f, 2400, 320, 0.04)) * lowpass(f, 3000, 4), bright: (h, f) => h ** -0.7 * (0.12 + bump(f, 660, 150, 1.3) + bump(f, 1120, 170, 0.8) + bump(f, 2700, 380, 0.16)) * lowpass(f, 4200, 4) },
  analog: { n: 5, detune: 12, vib: 0, rate: 0.13, width: 0.9, attack: 1.4, release: 2, noise: 0, dark: (h, f) => (1 / h) * lowpass(f, 380, 4), bright: (h, f) => (1 / h) * lowpass(f, 1700, 4) },
  sub: { n: 1, detune: 0, vib: 0, rate: 1, width: 0, attack: 0.08, release: 0.5, noise: 0, dark: (h) => (h === 1 ? 1 : h === 2 ? 0.18 : 0), bright: (h) => (h === 1 ? 1 : h < 5 ? 0.3 / h : 0) },
  pulse: { n: 2, detune: 7, vib: 0, rate: 1, width: 0.5, attack: 0.004, release: 0.12, noise: 0, dark: (h, f) => (h % 2 ? 1 / h : 0.25 / h) * lowpass(f, 700, 4), bright: (h, f) => (h % 2 ? 1 / h : 0.25 / h) * lowpass(f, 3600, 4) },
  flute: { n: 1, detune: 0, vib: 9, rate: 4.9, width: 0.1, attack: 0.09, release: 0.3, noise: 0.07, dark: (h) => [0, 1, 0.22, 0.09, 0.02][h] ?? 0, bright: (h) => [0, 1, 0.5, 0.2, 0.08, 0.03][h] ?? 0 },
};

/** A sustained note. `swell` shapes loudness over the note: 0 even, 1 opens up and closes again. */
export function sing(mix, voice, t, midi, dur, gain, { pan = 0, send = 0.35, bright = 0.5, swell = 0.35, attack, release } = {}) {
  const v = VOICES[voice], f0 = hz(midi), A = attack ?? v.attack, Rl = release ?? v.release;
  const dark = cached(`${voice}d${midi}`, () => table(f0, v.dark)), brt = cached(`${voice}b${midi}`, () => table(f0, v.bright));
  const i0 = Math.max(0, Math.floor(t * SR)), len = Math.floor((dur + Rl * 3) * SR), a = gain / Math.sqrt(v.n);
  const hold = Math.max(dur, 0.02), env = new Float32Array(len), mixb = new Float32Array(len);
  for (let i = 0; i < len; i++) { const s = i / SR; const on = 1 - Math.exp((-s * 3.2) / A), off = s > hold ? Math.exp((-(s - hold) * 3) / Rl) : 1, arc = 1 - swell + swell * Math.sin(Math.PI * Math.min(1, s / hold) ** 0.8); env[i] = on * off * (s > hold ? 1 - swell : arc); mixb[i] = Math.min(1, bright * (0.35 + 0.65 * on) * (0.6 + 0.4 * arc) * (s > hold ? off : 1)); }
  for (let k = 0; k < v.n; k++) {
    const cents = v.n > 1 ? ((k / (v.n - 1)) * 2 - 1) * v.detune + spread(v.detune * 0.3) : 0, inc = (f0 * 2 ** (cents / 1200) * N) / SR, late = Math.floor(rnd() * Math.min(0.05, A * 0.3) * SR);
    const p = Math.max(-1, Math.min(1, pan + (v.n > 1 ? ((k / (v.n - 1)) * 2 - 1) * v.width : 0))), gl = Math.cos((p + 1) * Math.PI / 4) * a, gr = Math.sin((p + 1) * Math.PI / 4) * a;
    let ph = rnd() * N, vp = rnd() * TAU; const vi = (TAU * v.rate * (0.92 + rnd() * 0.16)) / SR, vd = (v.vib / 1200) * Math.LN2, wander = spread(0.3);
    for (let i = late, j = i0 + late; i < len && j < mix.n; i++, j++) {
      const s = i / SR, depth = vd * Math.min(1, Math.max(0, (s - 0.25) * 1.6)); vp += vi; ph += inc * (1 + depth * (Math.sin(vp) + wander)); if (ph >= N) ph -= N; const q = ph | 0, fr = ph - q, d = dark[q] + (dark[q + 1] - dark[q]) * fr, b = brt[q] + (brt[q + 1] - brt[q]) * fr, x = (d + (b - d) * mixb[i]) * env[i];
      mix.L[j] += x * gl; mix.R[j] += x * gr; mix.sL[j] += x * gl * send; mix.sR[j] += x * gr * send;
    }
  }
  if (v.noise) { let lp = 0, hp = 0; const c = Math.min(0.6, (f0 * 5 * TAU) / SR); for (let i = 0, j = i0; i < len && j < mix.n; i++, j++) { lp += c * (rnd() * 2 - 1 - lp); hp += c * 0.3 * (lp - hp); const x = (lp - hp) * env[i] * v.noise * gain * 2.2; mix.L[j] += x; mix.R[j] += x * 0.8; mix.sL[j] += x * send; mix.sR[j] += x * send; } }
}

const STRUCK = {
  piano: { parts: 14, stretch: 0.00035, decay: 4.6, damp: 0.55, level: (h) => h ** -1.25 * (h % 7 === 0 ? 0.3 : 1), hit: 0.05, width: 0.35 },
  harp: { parts: 10, stretch: 0.0001, decay: 2.2, damp: 0.8, level: (h) => h ** -1.5, hit: 0.02, width: 0.3 },
  celesta: { ratios: [1, 2.76, 5.4, 8.9], parts: 4, stretch: 0, decay: 2.8, damp: 0.5, level: (h) => [0, 1, 0.24, 0.1, 0.04][h], hit: 0.01, width: 0.4 },
  bell: { ratios: [0.5, 1, 1.19, 1.5, 2, 2.74, 3.76, 5.1], parts: 8, stretch: 0, decay: 7, damp: 0.35, level: (h) => [0, 0.5, 1, 0.5, 0.35, 0.5, 0.2, 0.12, 0.06][h], hit: 0, width: 0.6 },
  timpani: { ratios: [1, 1.5, 1.98, 2.44, 2.9], parts: 5, stretch: 0, decay: 1.5, damp: 0.6, level: (h) => [0, 1, 0.6, 0.35, 0.18, 0.1][h], hit: 0.35, width: 0.2, loud: 0.75 },
  anvil: { ratios: [1, 1.47, 2.09, 2.56, 3.39, 4.08, 5.31, 6.87], parts: 8, stretch: 0, decay: 1.1, damp: 0.25, level: (h) => 0.9 / h ** 0.5, hit: 0.25, width: 0.4, loud: 0.6 },
};
/** Something struck or plucked: partials that fade at their own pace, the high ones first. */
export function strike(mix, kind, t, midi, gain, { pan = 0, send = 0.3, decay = 1 } = {}) {
  const v = STRUCK[kind], f0 = hz(midi), i0 = Math.max(0, Math.floor(t * SR));
  for (let h = 1; h <= v.parts; h++) {
    const f = f0 * (v.ratios ? v.ratios[h - 1] : h * Math.sqrt(1 + v.stretch * h * h * (f0 / 200))); if (f > 15000) break;
    const T = ((v.decay * decay) / (1 + v.damp * (h - 1))) * Math.min(2, (220 / f0) ** 0.35), len = Math.min(mix.n - i0, Math.floor(T * 1.6 * SR)), k = Math.exp(-6.9 / (T * SR * 1.5)), w = (TAU * f) / SR, p = Math.max(-1, Math.min(1, pan + spread(v.width))), g = gain * v.level(h) * (v.loud ?? 1.25);
    let s = 0, c = 1, e = 1; const ds = Math.sin(w), dc = Math.cos(w), gl = Math.cos((p + 1) * Math.PI / 4) * g, gr = Math.sin((p + 1) * Math.PI / 4) * g;
    for (let i = 0, j = i0; i < len; i++, j++) { const q = s * dc + c * ds; c = c * dc - s * ds; s = q; e *= k; const x = s * e * Math.min(1, i / 90); mix.L[j] += x * gl; mix.R[j] += x * gr; mix.sL[j] += x * gl * send; mix.sR[j] += x * gr * send; }
  }
  if (v.hit) noise(mix, t, 0.05, gain * v.hit, { lo: f0 * 1.5, hi: Math.min(9000, f0 * 14), send, pan });
}
/** Shaped noise: hits, breath, wind. `shape` gives loudness from 0 to 1 over its length; `sweep` moves the top. */
export function noise(mix, t, dur, gain, { lo = 200, hi = 4000, send = 0.3, pan = 0, shape, sweep, stereo = false } = {}) {
  const i0 = Math.max(0, Math.floor(t * SR)), len = Math.floor(dur * SR), gl = Math.cos((pan + 1) * Math.PI / 4) * gain * 1.4, gr = Math.sin((pan + 1) * Math.PI / 4) * gain * 1.4;
  let a = 0, a2 = 0, b = 0, c = 0, c2 = 0, d = 0; const kl = 1 - Math.exp((-TAU * lo) / SR); let kh = 1 - Math.exp((-TAU * hi) / SR);
  for (let i = 0, j = i0; i < len && j < mix.n; i++, j++) {
    const u = i / len; if (sweep && !(i & 63)) kh = 1 - Math.exp((-TAU * sweep(u)) / SR);
    const e = shape ? shape(u) : Math.exp(-6 * u) * Math.min(1, i / 40); const r = rnd() * 2 - 1; a += kh * (r - a); a2 += kh * (a - a2); b += kl * (a2 - b); const x = (a2 - b) * e;
    let y = x; if (stereo) { const r2 = rnd() * 2 - 1; c += kh * (r2 - c); c2 += kh * (c - c2); d += kl * (c2 - d); y = (c2 - d) * e; }
    mix.L[j] += x * gl; mix.R[j] += y * gr; mix.sL[j] += x * gl * send; mix.sR[j] += y * gr * send;
  }
}
/** A drum: a tone that drops, and the skin. */
export function drum(mix, t, gain, { from = 120, to = 52, dur = 0.9, skin = 0.35, bright = 1400, pan = 0, send = 0.3, drop = 28 } = {}) {
  const i0 = Math.max(0, Math.floor(t * SR)), len = Math.floor(dur * SR); let ph = 0; const gl = Math.cos((pan + 1) * Math.PI / 4) * gain * 1.4, gr = Math.sin((pan + 1) * Math.PI / 4) * gain * 1.4;
  for (let i = 0, j = i0; i < len && j < mix.n; i++, j++) { const s = i / SR; ph += (TAU * (to + (from - to) * Math.exp(-s * drop))) / SR; const x = Math.tanh(Math.sin(ph) * 1.5) * Math.exp((-s * 5.5) / dur) * Math.min(1, i / 60) * Math.min(1, (len - i) / 800); mix.L[j] += x * gl; mix.R[j] += x * gr; mix.sL[j] += x * gl * send; mix.sR[j] += x * gr * send; }
  if (skin) noise(mix, t, 0.12, gain * skin, { lo: 160, hi: bright, send, pan });
}
export const taiko = (m, t, g, pan = 0) => drum(m, t, g, { from: 135, to: 58 + spread(3), dur: 1.1, skin: 0.5, bright: 1700, pan, send: 0.35 });
export const boom = (m, t, g) => drum(m, t, g, { from: 74, to: 34, dur: 3, skin: 0.12, bright: 500, send: 0.4, drop: 6 });
export const snare = (m, t, g, pan = 0.1) => { drum(m, t, g * 0.35, { from: 230, to: 185, dur: 0.16, skin: 0, pan }); noise(m, t, 0.17, g * 0.8, { lo: 900, hi: 7500, pan, send: 0.3 }); };
export const tick = (m, t, g, pan = 0.3) => noise(m, t, 0.05, g, { lo: 5000, hi: 13000, pan, send: 0.15 });
export const cymbal = (m, t, g, swell = 0) => noise(m, t, swell || 3.5, g, { lo: 2500, hi: 12000, stereo: true, send: 0.5, shape: swell ? (u) => u ** 3 * Math.min(1, (1 - u) * 40) : (u) => Math.exp(-4.5 * u) * Math.min(1, u * 300) });
export const riser = (m, t, dur, g) => noise(m, t, dur, g, { lo: 250, hi: 800, stereo: true, send: 0.5, shape: (u) => u ** 2.4 * Math.min(1, (1 - u) * 60), sweep: (u) => 500 + 6500 * u * u });

/** The hall: eight delay lines feeding each other, with the air taking the top away. Then a soft ceiling. */
export function master(mix, { room = 4.2, wet = 0.5, damp = 5200, fadeOut = 0, level = 0.12, peak = 0.89 } = {}) {
  const D = [1557, 1867, 2203, 2591, 2927, 3323, 3767, 4211].map((x) => Math.floor((x * SR) / 32000)), B = D.map((d) => new Float32Array(d)), P = D.map(() => 0), lp = new Float64Array(8), g = D.map((d) => 10 ** ((-3 * d) / SR / room)), kd = 1 - Math.exp((-TAU * damp) / SR), pre = Math.floor(0.028 * SR), x = new Float64Array(8);
  let hl = 0, hr = 0;
  for (let i = 0; i < mix.n; i++) {
    let sum = 0; for (let k = 0; k < 8; k++) { const o = B[k][P[k]]; lp[k] += kd * (o - lp[k]); x[k] = lp[k] * g[k]; sum += x[k]; }
    const il = i >= pre ? mix.sL[i - pre] : 0, ir = i >= pre ? mix.sR[i - pre] : 0; hl += 0.012 * (il - hl); hr += 0.012 * (ir - hr); const a = il - hl, b = ir - hr; sum *= 0.25;
    for (let k = 0; k < 8; k++) { B[k][P[k]] = x[k] - sum + (k & 1 ? b : a) * 0.42; if (++P[k] >= D[k]) P[k] = 0; }
    mix.L[i] += (x[0] + x[2] - x[4] + x[6]) * wet; mix.R[i] += (x[1] - x[3] + x[5] + x[7]) * wet;
  }
  // Loudness from the busiest parts, so quiet passages stay quiet.
  const size = mix.n > 8 * SR ? SR / 2 : SR / 10, blocks = []; for (let i = 0; i + size < mix.n; i += size) { let p = 0; for (let j = i; j < i + size; j += 3) p += mix.L[j] ** 2 + mix.R[j] ** 2; blocks.push(Math.sqrt(p / (size / 1.5))); }
  blocks.sort((a, b) => b - a); const loud = blocks[mix.n > 8 * SR ? Math.floor(blocks.length * 0.15) : 0] || 1e-6, k = level / loud, f0 = mix.n - fadeOut * SR; let env = 1;
  // A limiter that looks ahead, so nothing clips and nothing pumps.
  const look = 220, rel = Math.exp(-1 / (0.25 * SR)); const hot = new Float32Array(mix.n); for (let i = 0; i < mix.n; i++) hot[i] = Math.max(Math.abs(mix.L[i]), Math.abs(mix.R[i])) * k;
  let hold = 0; for (let i = 0; i < mix.n; i++) { const ahead = hot[Math.min(mix.n - 1, i + look)]; hold = Math.max(ahead, hold * rel); const want = hold > peak ? peak / hold : 1; env += (want - env) * (want < env ? 0.02 : 0.0004); const fade = i > f0 ? Math.max(0, (mix.n - i) / (fadeOut * SR)) ** 1.5 : 1, q = k * env * fade; mix.L[i] = Math.max(-0.98, Math.min(0.98, mix.L[i] * q)); mix.R[i] = Math.max(-0.98, Math.min(0.98, mix.R[i] * q)); }
  return mix;
}
export function wav({ L, R, n }) {
  const b = Buffer.alloc(44 + n * 4); b.write("RIFF", 0); b.writeUInt32LE(36 + n * 4, 4); b.write("WAVEfmt ", 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(2, 22); b.writeUInt32LE(SR, 24); b.writeUInt32LE(SR * 4, 28); b.writeUInt16LE(4, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(n * 4, 40);
  for (let i = 0; i < n; i++) { b.writeInt16LE(Math.round(L[i] * 32767 + spread(0.5)), 44 + i * 4); b.writeInt16LE(Math.round(R[i] * 32767 + spread(0.5)), 46 + i * 4); } return b;
}
