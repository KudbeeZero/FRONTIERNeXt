/**
 * Reads the local observer (`continuum-observe/1`). Read-only. The browser computes neither side: it only rejects an answer
 * whose verdicts claim more agreement than its own numbers show.
 */
import { fromWire } from "@shared/continuumShadow";
import { OBSERVE_API, OBSERVE_MAX_EVENTS, OBSERVE_SCHEMA, observeRow, worstObserved, type ObserveEvent, type ObserveRow, type ObserveView } from "@shared/continuumObserve";

export type ObserveFetch = (path: string, init?: RequestInit) => Promise<Response>;
export type ObserveResult = { kind: "ok"; view: ObserveView } | { kind: "unwatched" } | { kind: "unavailable"; message: string };
const TIMEOUT_MS = 5_000;

function honest(r: ObserveRow): boolean {
  const rounding = fromWire(r.roundingBound);
  if (rounding.n < 0n || rounding.n * 1000n >= rounding.d) return false;
  return r.verdict === observeRow(r.name, fromWire(r.frontier), r.continuum ? fromWire(r.continuum) : null, rounding, fromWire(r.timingBound)).verdict;
}

export function readView(body: unknown): ObserveView | null {
  try {
    const v = body as ObserveView;
    if (v?.schema !== OBSERVE_SCHEMA || !v.engine || !v.territory || !v.performance || !Array.isArray(v.total) || !Array.isArray(v.events)) return null;
    if (v.source !== "live-local-game" && v.source !== "synthetic-fixture") return null;
    if (![...v.total, ...v.events.flatMap((e) => e.gained)].every(honest)) return null;
    return worstObserved([v.verdict, ...v.total.map((r) => r.verdict)]) === v.verdict ? v : null;
  } catch {
    return null;
  }
}

export const mergeEvents = (held: ObserveEvent[], fresh: ObserveEvent[]) =>
  [...held, ...fresh.filter((e) => !held.some((h) => h.seq === e.seq))].sort((a, b) => a.seq - b.seq).slice(-OBSERVE_MAX_EVENTS);

export function createObserverClient(get: ObserveFetch) {
  const read = (path: string) => get(path, { method: "GET", credentials: "include", signal: AbortSignal.timeout(TIMEOUT_MS) });
  return {
    /** Once, when the developer's build starts: a 404 means the observer is off and the inspector stays away. */
    async probe(): Promise<"on" | "off" | "unreachable"> {
      try {
        const res = await read(OBSERVE_API);
        return res.status === 404 ? "off" : res.ok ? "on" : "unreachable";
      } catch { return "unreachable"; }
    },
    async view(parcelId: string, after: number): Promise<ObserveResult> {
      try {
        const res = await read(`${OBSERVE_API}?parcelId=${encodeURIComponent(parcelId)}&after=${after}`);
        if (res.status === 404) return { kind: "unwatched" };
        if (!res.ok) return { kind: "unavailable", message: `the observer answered ${res.status}` };
        const view = readView(await res.json());
        return view ? { kind: "ok", view } : { kind: "unavailable", message: `the answer is not a consistent ${OBSERVE_SCHEMA} answer, so it is not shown` };
      } catch (e) {
        return { kind: "unavailable", message: e instanceof Error ? e.message : String(e) };
      }
    },
  };
}
