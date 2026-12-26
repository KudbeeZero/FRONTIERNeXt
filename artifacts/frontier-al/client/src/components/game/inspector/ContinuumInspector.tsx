/**
 * The developer inspector inside the real game. TerritoryHud mounts it only in a dev server with
 * VITE_CONTINUUM_INSPECTOR=true. It reads the territory data the HUD already has and listens to the query cache.
 */
import { useEffect, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { queryClient } from "@/lib/queryClient";
import { createJournal } from "@/lib/inspector/journal";
import type { TerritoryOverview } from "@shared/territory";
import { InspectorPanel } from "./InspectorPanel";

const storage = (() => { try { return window.sessionStorage; } catch { return undefined; } })();
const journal = createJournal(storage);

export default function ContinuumInspector({ overview, selectedParcelId }: { overview: TerritoryOverview | undefined; selectedParcelId: string | null }) {
  const [open, setOpen] = useState(false);
  const [received, setReceived] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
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
  return createPortal(
    open ? (
      <InspectorPanel
        territory={territory}
        serverNow={overview?.serverNow ?? null}
        receivedAgoMs={received === null ? null : Math.max(0, now - received)}
        entries={entries.filter((e) => e.parcelId === territory?.parcelId)}
        segments={territory ? journal.segments(territory.parcelId) : []}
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
