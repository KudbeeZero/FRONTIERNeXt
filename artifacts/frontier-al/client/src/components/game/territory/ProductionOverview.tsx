/**
 * Empire production: one card that answers "what is my economy doing?" for every base
 * (per-hour output, what is waiting, time until storage is full, why a base is not
 * producing, rare-drop progress) with a Collect all button. Every figure comes from
 * `summarizeProduction` over the server's own territory views, and Collect all calls
 * the same authoritative per-base collection a single press does.
 */
import { useState } from "react";
import { AlertTriangle, ArrowDownToLine, Gem } from "lucide-react";
import { TERRITORY_RESOURCES, type TerritoryView } from "@shared/territory";
import { summarizeProduction, type BaseProduction, type ProductionStatus } from "@shared/production";
import { errorText, useTerritoryActions } from "@/hooks/useTerritory";
import { collectSummary, mergeCollections } from "@/lib/collectSummary";
import { useToast } from "@/hooks/use-toast";
import { territoryUi } from "@/lib/territoryUi";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const STATUS_STYLE: Record<ProductionStatus, string> = {
  producing: "text-emerald-400",
  partly_full: "text-amber-400",
  storage_full: "text-amber-400",
  underpowered: "text-amber-400",
  no_mine: "text-muted-foreground",
  no_hq: "text-muted-foreground",
};
const STATUS_LABEL: Record<ProductionStatus, string> = {
  producing: "Producing",
  partly_full: "Partly full",
  storage_full: "Storage full",
  underpowered: "Underpowered",
  no_mine: "No Mine",
  no_hq: "No HQ",
};

export function formatMinutes(m: number | null): string {
  if (m === null) return "—";
  if (m <= 0) return "now";
  if (m < 1) return "<1m";
  const t = Math.round(m); // round first: 59.6 is "1h 0m", never "60m" or "1h 60m"
  if (t < 60) return `${t}m`;
  return `${Math.floor(t / 60)}h ${t % 60}m`;
}

/** The same unit as everywhere else in the base window. */
const perMinute = (hourly: number) => (hourly <= 0 ? "—" : `+${(hourly / 60).toFixed(1)}`);

export function ProductionOverview({ playerId, territories, activeParcelId }: { playerId: string; territories: TerritoryView[]; activeParcelId: string | null }) {
  const summary = summarizeProduction(territories);
  const { collect } = useTerritoryActions(playerId);
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  if (territories.length === 0) return null;

  const collectAll = async () => {
    setBusy(true);
    const done: { moved: Record<string, number>; rewards?: { minerals?: Record<string, number>; lootBoxes?: number } }[] = [];
    const failed: { plotId: number; error: unknown }[] = [];
    // One authoritative collection per base, in sequence (each is atomic on the server). A base
    // that fails does not stop the others, and what was collected is always reported.
    for (const b of summary.bases.filter((x) => x.collectable)) {
      try {
        done.push(await collect.mutateAsync(b.parcelId));
      } catch (error) {
        failed.push({ plotId: b.plotId, error });
      }
    }
    const merged = mergeCollections(done);
    const text = collectSummary(merged.moved, merged.rewards);
    if (failed.length === 0) {
      toast(text);
    } else {
      const why = `Could not collect from ${failed.map((f) => `#${f.plotId}`).join(", ")}: ${errorText(failed[0].error)}`;
      toast({ title: done.length ? "Collected, with problems" : "Not collected", description: [text.description, why].filter(Boolean).join(" · "), variant: "destructive" });
    }
    setBusy(false);
  };

  return (
    <section className="rounded-lg border border-cyan-500/25 bg-cyan-500/5 p-3" data-testid="production-overview" aria-label="Empire production">
      <div className="flex items-center justify-between gap-2">
        <p className="font-display text-xs uppercase tracking-wider text-cyan-300">Empire production</p>
        <span className="font-mono text-[10px] text-muted-foreground">{summary.bases.length} base{summary.bases.length === 1 ? "" : "s"}</span>
      </div>
      <div className="mt-2 grid grid-cols-5 gap-1 text-center font-mono" data-testid="production-totals">
        {TERRITORY_RESOURCES.map((r) => (
          <div key={r}>
            <p className="font-sans text-[11px] capitalize text-muted-foreground">{r}</p>
            <p className="text-[13px]">{perMinute(summary.perHour[r])}{summary.perHour[r] > 0 && <span className="text-[10px] text-muted-foreground">/min</span>}</p>
            <p className="font-sans text-[10px] text-muted-foreground" title="Waiting to be collected">{Math.floor(summary.uncollected[r])} waiting</p>
          </div>
        ))}
      </div>
      <Button
        className="mt-2 h-8 w-full font-display text-xs uppercase tracking-widest"
        onClick={collectAll}
        disabled={busy || summary.collectable === 0}
        data-testid="button-collect-all-bases"
      >
        <ArrowDownToLine className="mr-1.5 h-3.5 w-3.5" />
        {busy ? "Collecting…" : summary.collectable === 0 ? "Nothing to collect yet" : `Collect all (${summary.collectable} base${summary.collectable === 1 ? "" : "s"})`}
      </Button>
      <ul className="mt-2 space-y-1">
        {summary.bases.map((b) => (
          <BaseRow key={b.parcelId} base={b} active={b.parcelId === activeParcelId} />
        ))}
      </ul>
    </section>
  );
}

/** How a single base is doing, without the totals its own table already shows. */
export function BaseStatus({ territory }: { territory: TerritoryView }) {
  const base = summarizeProduction([territory]).bases[0];
  if (!base) return null;
  const quiet = base.status === "producing";
  const rolls = Math.floor(base.rareRolls + 1e-9);
  return (
    <div className="text-xs leading-relaxed" data-testid="base-status">
      <p className={cn("font-semibold", STATUS_STYLE[base.status])}>
        {STATUS_LABEL[base.status]}
        {quiet && base.minutesToFull !== null && <span className="font-normal text-muted-foreground"> · a store is full in {formatMinutes(base.minutesToFull)}</span>}
      </p>
      {!quiet && <p className="text-muted-foreground">{base.statusText}</p>}
      {base.mineLevel > 0 && <p className="flex items-center gap-1.5 text-purple-300"><Gem className="h-3.5 w-3.5" aria-hidden />{rolls} of {base.rareRollsCap} chances of a rare find, used when you collect</p>}
    </div>
  );
}

function BaseRow({ base: b, active }: { base: BaseProduction; active: boolean }) {
  const attention = b.status === "storage_full" || b.status === "partly_full" || b.status === "underpowered";
  return (
    <li>
      <button
        type="button"
        onClick={() => territoryUi.openBase(b.parcelId)}
        className={cn("w-full rounded-md border px-2 py-1.5 text-left", active ? "border-cyan-400/60 bg-cyan-500/10" : "border-border/60 hover:border-cyan-500/40")}
        data-testid={`production-base-${b.plotId}`}
        aria-current={active || undefined}
      >
        <span className="flex items-center gap-2 font-mono text-[11px]">
          <span className="font-semibold">#{b.plotId}</span>
          <span className={cn("flex items-center gap-1", STATUS_STYLE[b.status])} data-testid={`production-status-${b.plotId}`}>
            {attention && <AlertTriangle className="h-3 w-3" aria-hidden />}
            {STATUS_LABEL[b.status]}
          </span>
          <span className="ml-auto text-muted-foreground">Mine L{b.mineLevel} · {b.minutesToFull === null ? "idle" : b.minutesToFull === 0 ? "a store is full" : `a store fills in ${formatMinutes(b.minutesToFull)}`}</span>
        </span>
        <span className="mt-0.5 block text-[10px] text-muted-foreground">{b.statusText}</span>
        {b.mineLevel > 0 && (
          <span className="mt-0.5 flex items-center gap-1 font-mono text-[10px] text-purple-300" data-testid={`production-rare-${b.plotId}`}>
            <Gem className="h-3 w-3" aria-hidden />
            Rare finds: {Math.floor(b.rareRolls + 1e-9)} of {b.rareRollsCap} chances saved
            {b.rareRolls >= b.rareRollsCap - 1e-9 ? " · full: collect to use them" : b.minutesToNextRoll !== null ? ` · next in ~${formatMinutes(b.minutesToNextRoll)} of mining` : " · not mining now"}
          </span>
        )}
      </button>
    </li>
  );
}
