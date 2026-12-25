/**
 * The plainest event queue that answers a `/3` input: walk the events in order, produce up to each one, apply it. It is the
 * baseline to beat. `compile*` turns the wire text into numbers (state construction); `run*` is the compute that is timed.
 *
 * `exact` uses the engine's rounding policy (none). Every store, rate and cap of a case is an integer over one common
 * denominator, so the loop is BigInt add, multiply and compare with no gcd; only reward progress is kept as a fraction.
 * `float` is float64, the game's policy.
 */
import { TERRITORY_RESOURCES } from "@shared/territory";
import type { TimelineInput } from "./timeline";

type Q = { num: string; den: string };
const N = TERRITORY_RESOURCES.length;
const MINE_OUTPUT = 3; // iron, fuel, crystal are the first three resources

const gcd = (a: bigint, b: bigint): bigint => { while (b) [a, b] = [b, a % b]; return a; };

interface Terms<T> { rates: T[]; cap: T; mine: boolean; buildings: unknown; construction: unknown }
interface Prepared<T> {
  t0: number; target: number; stock: T[]; first: Terms<T>; progressN: bigint; progressD: bigint; rollMs: number; progressCap: number;
  events: { at: number; terms: Terms<T> | null }[];
}

function compile<T>(input: TimelineInput, value: (q: Q) => T): Prepared<T> {
  const terms = (x: { rates?: Record<string, Q>; cap?: Q; buildings?: { mine?: number }; construction?: unknown }): Terms<T> => ({
    rates: TERRITORY_RESOURCES.map((r) => value(x.rates![r])), cap: value(x.cap!), mine: (x.buildings!.mine ?? 0) > 0, buildings: x.buildings, construction: x.construction,
  });
  const rollMs = Number(input.reward.rollMs.num) / Number(input.reward.rollMs.den);
  return {
    t0: Number(input.t0Ms), target: Number(input.targetMs), stock: TERRITORY_RESOURCES.map((r) => value(input.stock[r])), first: terms(input),
    progressN: BigInt(input.reward.progress.num), progressD: BigInt(input.reward.progress.den), rollMs,
    progressCap: Number(input.reward.progressCap.num) / Number(input.reward.progressCap.den),
    events: input.events.map((e) => ({ at: Number(e.atMs), terms: e.kind === "production" ? terms(e) : null })),
  };
}

export const compileFloat = (input: TimelineInput) => compile(input, (q) => Number(q.num) / Number(q.den));

export function compileExact(input: TimelineInput) {
  const all = [input, ...input.events.filter((e) => e.kind === "production")] as { rates: Record<string, Q>; cap: Q }[];
  const dens = [...Object.values(input.stock), ...all.flatMap((t) => [t.cap, ...Object.values(t.rates)])].map((q) => BigInt(q.den));
  const D = dens.reduce((l, d) => (l / gcd(l, d)) * d, 1n);
  return { ...compile(input, (q) => BigInt(q.num) * (D / BigInt(q.den))), D };
}

export function runExact(p: ReturnType<typeof compileExact>) {
  const { D } = p;
  const stock = p.stock.slice();
  const produced = Array<bigint>(N).fill(0n), collected = Array<bigint>(N).fill(0n), overflow = Array<bigint>(N).fill(0n);
  let terms = p.first, now = p.t0, rolls = 0n;
  // Reward progress in milliseconds of productive mining, as pn / pd.
  const rollMs = BigInt(p.rollMs);
  let pn = p.progressN * rollMs, pd = p.progressD;
  const capMs = BigInt(p.progressCap) * rollMs;

  const advance = (to: number) => {
    if (to <= now) return;
    const dt = BigInt(to - now);
    const { rates, cap } = terms;
    if (terms.mine) {
      // The longer of the iron and crystal times to full, as a fraction; then no longer than the step.
      let n = 0n, d = 1n;
      for (const r of [0, 2]) {
        if (rates[r] > 0n && cap > stock[r] && (cap - stock[r]) * d > n * rates[r]) { n = cap - stock[r]; d = rates[r]; }
      }
      if (n >= dt * d) pn += dt * pd;
      else if (n > 0n) { pn = pn * d + n * pd; pd *= d; const g = gcd(pn, pd); pn /= g; pd /= g; }
      if (pn > capMs * pd) { pn = capMs; pd = 1n; }
    }
    for (let r = 0; r < N; r++) {
      const made = rates[r] * dt;
      const full = stock[r] > cap ? stock[r] : cap;
      const sum = stock[r] + made;
      produced[r] += made;
      if (sum > full) { overflow[r] += sum - full; stock[r] = full; } else stock[r] = sum;
    }
    now = to;
  };

  for (const e of p.events) {
    advance(e.at);
    if (e.terms) { terms = e.terms; continue; }
    let mined = 0n;
    for (let r = 0; r < N; r++) {
      const whole = stock[r] / D;
      stock[r] -= whole * D;
      collected[r] += whole * D;
      if (r < MINE_OUTPUT) mined += whole;
    }
    if (terms.mine && mined > 0n) {
      const unit = pd * rollMs;
      const paid = (pn * 1_000_000_000n + unit) / (unit * 1_000_000_000n);
      rolls += paid;
      pn -= paid * unit;
      if (pn < 0n) pn = 0n;
    }
  }
  advance(p.target);

  const q = (num: bigint, den = D) => ({ num: String(num), den: String(den) });
  const per = <T>(f: (i: number) => T) => Object.fromEntries(TERRITORY_RESOURCES.map((r, i) => [r, f(i)]));
  return {
    state: { stock: per((i) => q(stock[i])), rewardProgress: q(pn, pd * rollMs), buildings: terms.buildings, construction: terms.construction, accruedAtMs: String(p.target) },
    totals: per((i) => ({ produced: q(produced[i]), collected: q(collected[i]), overflow: q(overflow[i]) })),
    rolls: String(rolls),
  };
}

export function runFloat(p: ReturnType<typeof compileFloat>) {
  const stock = p.stock.slice();
  const produced = Array<number>(N).fill(0), collected = Array<number>(N).fill(0), overflow = Array<number>(N).fill(0);
  let terms = p.first, now = p.t0, rolls = 0;
  let progress = Number(p.progressN) / Number(p.progressD);

  const advance = (to: number) => {
    if (to <= now) return;
    const dt = to - now;
    const { rates, cap } = terms;
    if (terms.mine) {
      const room = (r: number) => (rates[r] > 0 ? Math.max(0, (cap - stock[r]) / rates[r]) : 0);
      progress = Math.min(p.progressCap, Math.max(0, progress) + Math.min(dt, Math.max(room(0), room(2))) / p.rollMs);
    }
    for (let r = 0; r < N; r++) {
      const made = rates[r] * dt;
      const full = stock[r] > cap ? stock[r] : cap;
      const sum = stock[r] + made;
      produced[r] += made;
      if (sum > full) { overflow[r] += sum - full; stock[r] = full; } else stock[r] = sum;
    }
    now = to;
  };

  for (const e of p.events) {
    advance(e.at);
    if (e.terms) { terms = e.terms; continue; }
    let mined = 0;
    for (let r = 0; r < N; r++) {
      const whole = Math.floor(stock[r]);
      stock[r] -= whole;
      collected[r] += whole;
      if (r < MINE_OUTPUT) mined += whole;
    }
    if (terms.mine && mined > 0) {
      const paid = Math.floor(progress + 1e-9);
      rolls += paid;
      progress = Math.max(0, progress - paid);
    }
  }
  advance(p.target);

  const per = <T>(f: (i: number) => T) => Object.fromEntries(TERRITORY_RESOURCES.map((r, i) => [r, f(i)])) as Record<(typeof TERRITORY_RESOURCES)[number], T>;
  return {
    stock: per((i) => stock[i]), rewardProgress: progress, totals: per((i) => ({ produced: produced[i], collected: collected[i], overflow: overflow[i] })),
    rolls, buildings: terms.buildings, construction: terms.construction,
  };
}
