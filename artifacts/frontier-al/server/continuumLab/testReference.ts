/** For tests only: a small exact stand-in for the external engine, written separately from the code under test. */
import { fromWire, radd, rat, rdiv, rmul, rsub, toWire, type Rat } from "@shared/continuumShadow";
import type { EngineAnswer } from "./shadowEngine";

const R = ["iron", "fuel", "crystal", "food", "research"] as const;
const less = (a: Rat, b: Rat) => a.n * b.d < b.n * a.d;
const min = (a: Rat, b: Rat) => (less(a, b) ? a : b), max = (a: Rat, b: Rat) => (less(a, b) ? b : a);
const ZERO = rat(0n), all = <T>(f: (r: (typeof R)[number]) => T) => Object.fromEntries(R.map((r) => [r, f(r)])) as Record<(typeof R)[number], T>;

/** Walks the events in order. Nothing is shared with the code under test except the fraction helpers. */
export function reference(input: any): EngineAnswer {
  let terms = input, at = BigInt(input.t0Ms), progress = fromWire(input.reward.progress), rolls = 0n;
  const stock = all((r) => fromWire(input.stock[r])), sum = all(() => ({ produced: ZERO, collected: ZERO, overflow: ZERO }));
  const roll = fromWire(input.reward.rollMs), most = fromWire(input.reward.progressCap);
  const to = (t: bigint) => {
    const ms = rat(t - at), cap = fromWire(terms.cap), rate = all((r) => fromWire(terms.rates[r]));
    if (terms.buildings.mine > 0) {
      const room = (r: "iron" | "crystal") => (rate[r].n ? max(ZERO, rdiv(rsub(cap, stock[r]), rate[r])) : ZERO);
      progress = min(most, radd(progress, rdiv(min(ms, max(room("iron"), room("crystal"))), roll)));
    }
    for (const r of R) {
      const made = rmul(rate[r], ms), next = max(stock[r], min(cap, radd(stock[r], made)));
      sum[r].produced = radd(sum[r].produced, made);
      sum[r].overflow = radd(sum[r].overflow, rsub(radd(stock[r], made), next));
      stock[r] = next;
    }
    at = t;
  };
  for (const e of input.events) {
    to(BigInt(e.atMs));
    if (e.kind === "production") { terms = e; continue; }
    let mined = 0n;
    for (const r of R) {
      const whole = stock[r].n / stock[r].d;
      stock[r] = rsub(stock[r], rat(whole)); sum[r].collected = radd(sum[r].collected, rat(whole));
      if (r === "iron" || r === "fuel" || r === "crystal") mined += whole;
    }
    if (terms.buildings.mine > 0 && mined > 0n) { const p = radd(progress, rat(1n, 1_000_000_000n)), n = p.n / p.d; rolls += n; progress = max(ZERO, rsub(progress, rat(n))); }
  }
  to(BigInt(input.targetMs));
  return {
    processed: true, unsupported: [], rolls: String(rolls),
    state: { stock: all((r) => toWire(stock[r])), rewardProgress: toWire(progress), buildings: terms.buildings, construction: terms.construction, accruedAtMs: input.targetMs },
    totals: all((r) => ({ produced: toWire(sum[r].produced), collected: toWire(sum[r].collected), overflow: toWire(sum[r].overflow) })),
  };
}
