/**
 * Reads the local observer (`continuum-observe/2`). Read-only, always with the player's own session. The browser computes
 * neither side: it only rejects an answer whose verdicts claim more agreement than its own numbers show.
 */
import { fromWire } from "@shared/continuumShadow";
import { OBSERVE_API, OBSERVE_MAX_EVENTS, OBSERVE_SCHEMA, observeRow, worstObserved, type ObserveEvent, type ObserveRow, type ObserveView } from "@shared/continuumObserve";

export type ObserveFetch = (path: string, init?: RequestInit) => Promise<Response>;
export type ObserveResult = { kind: "ok"; view: ObserveView } | { kind: "unwatched" } | { kind: "signed-out" } | { kind: "forbidden" } | { kind: "unavailable"; message: string };
const TIMEOUT_MS = 5_000;

function honest(r: ObserveRow): boolean {
  const rounding = fromWire(r.roundingBound);
  if (rounding.n < 0n || rounding.n * 1000n >= rounding.d) return false;
  return r.verdict === observeRow(r.name, fromWire(r.frontier), r.continuum ? fromWire(r.continuum) : null, rounding, fromWire(r.timingBound)).verdict;
}
// Each gain is checked on its own. It is not held against the event's verdict: that one is about the totals since watching
// began, a gain only about the step since the event before, and the two may rightly differ.
const honestEvent = (e: ObserveEvent) => e.gained.every(honest);

export function readView(body: unknown): ObserveView | null {
  try {
    const v = body as ObserveView;
    if (v?.schema !== OBSERVE_SCHEMA || !v.engine || !v.territory || !v.health || !v.performance || !Array.isArray(v.total) || !Array.isArray(v.events) || !Array.isArray(v.uncertainty)) return null;
    if (v.source !== "live-local-game" && v.source !== "synthetic-fixture") return null;
    if (!v.total.every(honest) || !v.events.every(honestEvent)) return null;
    return worstObserved([v.verdict, ...v.total.map((r) => r.verdict)]) === v.verdict ? v : null;
  } catch {
    return null;
  }
}

/** A newer copy of an event (a pending one that got its verdict) replaces the held one. */
export const mergeEvents = (held: ObserveEvent[], fresh: ObserveEvent[]) =>
  [...new Map([...held, ...fresh].map((e) => [e.seq, e])).values()].sort((a, b) => a.seq - b.seq).slice(-OBSERVE_MAX_EVENTS);
/** The `after` to ask with: everything from the oldest event still waiting for its verdict. */
export const askAfter = (held: ObserveEvent[]) => {
  const pending = held.find((e) => e.verdict === "pending");
  return pending ? pending.seq - 1 : (held[held.length - 1]?.seq ?? 0);
};

export function createObserverClient(get: ObserveFetch, session: () => string | null) {
  const read = (path: string) => {
    const token = session();
    return get(path, { method: "GET", credentials: "include", headers: token ? { Authorization: `Bearer ${token}` } : {}, signal: AbortSignal.timeout(TIMEOUT_MS) });
  };
  return {
    /** A 404 on the bare path means the observer is off; a 401 means "not yet": ask again after sign-in. */
    async probe(): Promise<"on" | "off" | "signed-out" | "unreachable"> {
      try {
        const res = await read(OBSERVE_API);
        return res.status === 404 ? "off" : res.status === 401 ? "signed-out" : res.ok ? "on" : "unreachable";
      } catch { return "unreachable"; }
    },
    async view(parcelId: string, after: number): Promise<ObserveResult> {
      try {
        const res = await read(`${OBSERVE_API}?parcelId=${encodeURIComponent(parcelId)}&after=${after}`);
        if (res.status === 401) return { kind: "signed-out" };
        if (res.status === 403) return { kind: "forbidden" };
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
