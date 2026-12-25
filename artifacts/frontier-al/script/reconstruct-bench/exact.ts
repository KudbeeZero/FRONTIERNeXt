/** Exact rationals on BigInt. Nothing here rounds; `toNumber` is the one place a double is produced, correctly rounded. */
export interface R { n: bigint; d: bigint }

const gcd = (a: bigint, b: bigint): bigint => { while (b) [a, b] = [b, a % b]; return a < 0n ? -a : a; };
export function rat(n: bigint, d = 1n): R {
  if (d === 0n) throw new Error("zero denominator");
  if (d < 0n) { n = -n; d = -d; }
  const g = gcd(n, d) || 1n;
  return { n: n / g, d: d / g };
}
export const add = (a: R, b: R) => rat(a.n * b.d + b.n * a.d, a.d * b.d);
export const sub = (a: R, b: R) => rat(a.n * b.d - b.n * a.d, a.d * b.d);
export const mul = (a: R, b: R) => rat(a.n * b.n, a.d * b.d);
export const div = (a: R, b: R) => rat(a.n * b.d, a.d * b.n);
export const cmp = (a: R, b: R) => { const x = a.n * b.d - b.n * a.d; return x < 0n ? -1 : x > 0n ? 1 : 0; };
export const eq = (a: R, b: R) => cmp(a, b) === 0;
export const min = (a: R, b: R) => (cmp(a, b) <= 0 ? a : b);
export const max = (a: R, b: R) => (cmp(a, b) >= 0 ? a : b);
export const abs = (a: R) => (a.n < 0n ? { n: -a.n, d: a.d } : a);
export const floorOf = (a: R): bigint => (a.n >= 0n ? a.n / a.d : -((-a.n + a.d - 1n) / a.d));
export const toText = (a: R) => `${a.n}/${a.d}`;

/** Plain decimal text, as JavaScript prints a number without an exponent, or with one. */
export function fromDecimal(text: string): R {
  const m = /^(-?)([0-9]+)(?:\.([0-9]+))?(?:e([+-]?[0-9]+))?$/i.exec(text);
  if (!m) throw new Error(`not a decimal: ${text}`);
  const frac = m[3] ?? "";
  const scale = frac.length - Number(m[4] ?? 0);
  const n = BigInt(m[2] + frac) * (m[1] ? -1n : 1n);
  return scale >= 0 ? rat(n, 10n ** BigInt(scale)) : rat(n * 10n ** BigInt(-scale));
}
/** The decimal a float identifies (its shortest round trip): the value a constant such as 0.6 means. */
export const meant = (x: number) => fromDecimal(String(x));
/** The exact binary value of a double. */
export function exactOf(x: number): R {
  if (!Number.isFinite(x)) throw new Error(`not finite: ${x}`);
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, x);
  const bits = view.getBigUint64(0);
  const exponent = Number((bits >> 52n) & 0x7ffn);
  const mantissa = (bits & 0xfffffffffffffn) | (exponent ? 1n << 52n : 0n);
  const e = (exponent || 1) - 1075;
  const signed = bits >> 63n ? -mantissa : mantissa;
  return e >= 0 ? rat(signed << BigInt(e)) : rat(signed, 1n << BigInt(-e));
}
/** Nearest double, ties to even (normal range). */
export function toNumber(a: R): number {
  if (a.n === 0n) return 0;
  if (a.n < 0n) return -toNumber(abs(a));
  let shift = 54 - (a.n.toString(2).length - a.d.toString(2).length);
  const scaled = () => (shift >= 0 ? [a.n << BigInt(shift), a.d] : [a.n, a.d << BigInt(-shift)]);
  let [n, d] = scaled();
  while (n / d >= 1n << 54n) { shift--; [n, d] = scaled(); }
  while (n / d < 1n << 53n) { shift++; [n, d] = scaled(); }
  let q = n / d;
  const sticky = n % d !== 0n;
  const round = q & 1n;
  q >>= 1n;
  if (round && (sticky || q & 1n)) q += 1n;
  return Number(q) * 2 ** (1 - shift);
}
export const ZERO: R = rat(0n);
