/**
 * Reads the local shadow server (`continuum-shadow/1`). The browser computes neither side: it only checks that what
 * arrived agrees with itself, so a row, ledger or verdict that overstates agreement is rejected instead of shown.
 */
import { SHADOW_API, SHADOW_SCHEMA, fromWire, radd, rsub, verdictOf, worst, type ShadowAction, type ShadowReplay, type ShadowRow, type ShadowScenario, type ShadowView } from "@shared/continuumShadow";

export type ShadowFetch = (path: string, init?: RequestInit) => Promise<Response>;
export type ShadowResult<T> = { kind: "ok"; value: T } | { kind: "off" } | { kind: "refused"; message: string } | { kind: "error"; message: string };

/** A row is shown only if its verdict follows from its own numbers, and its allowance is small enough to be rounding. */
function honest(r: ShadowRow): boolean {
  const bound = fromWire(r.roundingBound);
  if (bound.n < 0n || bound.n * 1000n >= bound.d) return false;
  return r.verdict === (r.continuum ? verdictOf(rsub(fromWire(r.frontier), fromWire(r.continuum)), bound) : "missing");
}

export function readView(body: unknown): ShadowView | null {
  try {
    const v = body as ShadowView;
    if (v?.schema !== SHADOW_SCHEMA || !v.territory || !v.engine || !Array.isArray(v.steps) || !Array.isArray(v.actions)) return null;
    const rows = [...v.stored, ...v.collected];
    // Collected units are whole numbers and get no rounding allowance.
    if (v.collected.some((r) => r.roundingBound.num !== "0")) return null;
    const inSteps = v.steps.flatMap((s) => [...s.stored, ...(s.interval?.gained ?? [])]);
    if (![...rows, ...inSteps].every(honest)) return null;
    if (v.steps.some((s) => worst([s.verdict, ...s.stored.map((r) => r.verdict)]) !== s.verdict)) return null;
    for (const l of v.ledger) {
      const d = rsub(radd(fromWire(l.start), fromWire(l.produced)), radd(radd(fromWire(l.stored), fromWire(l.collected)), fromWire(l.overflow)));
      if (l.holds !== (d.n === 0n)) return null;
    }
    // The overall verdict may be worse than the rows (a building differs), never better.
    return worst([v.verdict, ...rows.map((r) => r.verdict)]) === v.verdict ? v : null;
  } catch {
    return null;
  }
}

export function createShadowClient(get: ShadowFetch) {
  async function call<T>(path: string, parse: (body: unknown) => T | null, body?: object): Promise<ShadowResult<T>> {
    try {
      const res = await get(path, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : { method: "GET" });
      if (res.status === 404) return { kind: "off" };
      const json = (await res.json().catch(() => null)) as { error?: string } | null;
      if (res.status === 409) return { kind: "refused", message: String(json?.error ?? "The game refused that.") };
      if (!res.ok) return { kind: "error", message: `The shadow server answered ${res.status}.` };
      const value = parse(json);
      return value ? { kind: "ok", value } : { kind: "error", message: `The answer is not a consistent ${SHADOW_SCHEMA} answer, so it is not shown.` };
    } catch (e) {
      return { kind: "error", message: e instanceof Error ? e.message : String(e) };
    }
  }
  const replayOf = (b: unknown) => ((b as ShadowReplay)?.schema === SHADOW_SCHEMA && typeof (b as ShadowReplay).identical === "boolean" ? (b as ShadowReplay) : null);
  return {
    view: () => call(SHADOW_API.view, readView),
    act: (action: ShadowAction) => call(SHADOW_API.act, readView, { action }),
    reset: (scenario: ShadowScenario) => call(SHADOW_API.reset, readView, { scenario }),
    restartEngine: () => call(SHADOW_API.restartEngine, readView, {}),
    replay: () => call(SHADOW_API.replay, replayOf, {}),
  };
}
