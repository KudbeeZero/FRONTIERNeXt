/**
 * The developer inspector inside the real game. TerritoryHud mounts it only in a build with VITE_CONTINUUM_INSPECTOR=true.
 * It asks the server once, after sign-in, whether the observer is on (404: show nothing), and then only while the panel is open.
 */
import { useEffect, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { queryClient } from "@/lib/queryClient";
import { createJournal } from "@/lib/inspector/journal";
import { askAfter, createObserverClient, mergeEvents } from "@/lib/inspector/observer";
import { getAuthToken } from "@/lib/authToken";
import { resolveApiUrl } from "@/lib/queryClient";
import type { ObserveEvent, ObserveView } from "@shared/continuumObserve";
import type { TerritoryOverview } from "@shared/territory";
import { InspectorPanel } from "./InspectorPanel";
import type { ObserverState } from "./ObserverSection";

const storage = (() => { try { return window.sessionStorage; } catch { return undefined; } })();
const journal = createJournal(storage);
const observer = createObserverClient((path, init) => fetch(resolveApiUrl(path), init), getAuthToken);
const POLL_MS = 3_000;
interface Held { parcelId: string; view: ObserveView | null; events: ObserveEvent[]; at: number; requestMs: number; problem: string | null; refused: "unwatched" | "signed-out" | "forbidden" | null }

export default function ContinuumInspector({ overview, selectedParcelId }: { overview: TerritoryOverview | undefined; selectedParcelId: string | null }) {
  const [open, setOpen] = useState(false);
  const [received, setReceived] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [probe, setProbe] = useState<"asking" | "on" | "off" | "signed-out" | "unreachable">("asking");
  const [held, setHeld] = useState<Held | null>(null);
  const [requests, setRequests] = useState(0);
  // Signed out is "not yet": asked once more when the game first has this player's territories.
  const signedIn = !!overview;
  useEffect(() => { if (probe === "asking" || probe === "signed-out") void observer.probe().then(setProbe); }, [signedIn]);
  const entries = useSyncExternalStore(journal.subscribe, journal.entries);
  useEffect(() => journal.attach(queryClient), []);
  useEffect(() => { if (overview) setReceived(Date.now()); }, [overview]);
  // Only an open panel needs a clock, to notice that answers stopped arriving.
  useEffect(() => {
    if (!open) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 5_000);
    return () => clearInterval(timer);
  }, [open]);

  const territory = overview?.territories.find((t) => t.parcelId === selectedParcelId) ?? overview?.territories[0] ?? null;
  const parcelId = territory?.parcelId ?? null;
  // One request in flight at a time, the next one scheduled after it ends; none while the panel is closed.
  useEffect(() => {
    if (!open || !parcelId) return;
    let stopped = false, timer: ReturnType<typeof setTimeout>, events: ObserveEvent[] = [], view: ObserveView | null = null, at = 0;
    const poll = async () => {
      const started = performance.now();
      const r = await observer.view(parcelId, askAfter(events));
      if (stopped) return;
      if (r.kind === "ok") {
        // A comparison that began again (server restart) numbers its events afresh: drop the old ones and ask from 0.
        const restarted = !!view && view.watchingSinceMs !== r.view.watchingSinceMs;
        view = r.view; at = Date.now();
        events = restarted ? [] : mergeEvents(events, r.view.events);
      }
      setRequests((n) => n + 1);
      setHeld({ parcelId, view, events, at, requestMs: performance.now() - started, problem: r.kind === "unavailable" ? r.message : null, refused: r.kind === "ok" || r.kind === "unavailable" ? null : r.kind });
      timer = setTimeout(poll, POLL_MS);
    };
    void poll();
    return () => { stopped = true; clearTimeout(timer); };
  }, [open, parcelId]);

  if (probe === "asking" || probe === "off" || probe === "signed-out") return null;
  const current = held?.parcelId === parcelId ? held : null;
  const state: ObserverState = !current ? { kind: "loading" }
    : current.refused ? { kind: current.refused }
    : !current.view ? { kind: "unavailable", message: current.problem ?? "no answer" }
    : { kind: "ok", view: current.view, events: current.events, ageMs: Math.max(0, now - current.at), requestMs: current.requestMs, requests, problem: current.problem };
  return createPortal(
    open ? (
      <InspectorPanel
        territory={territory}
        serverNow={overview?.serverNow ?? null}
        receivedAgoMs={received === null ? null : Math.max(0, now - received)}
        entries={entries.filter((e) => e.parcelId === territory?.parcelId)}
        segments={territory ? journal.segments(territory.parcelId) : []}
        observer={state}
        onClose={() => setOpen(false)}
      />
    ) : (
      <button type="button" data-testid="inspector-open" onClick={() => setOpen(true)} className="fixed bottom-36 left-3 z-[49] h-10 rounded-full border border-border bg-card/95 px-3 font-display text-[11px] uppercase tracking-wider shadow-lg md:bottom-4">
        Inspector
      </button>
    ),
    document.body,
  );
}
