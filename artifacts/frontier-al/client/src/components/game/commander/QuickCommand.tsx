/**
 * Quick Command: the Commander's two-minute control surface. Six tiles, each showing real recorded state and,
 * where there is something to do, running an existing game action (collect, defend, open a base, claim, open the
 * Commander). Nothing here is computed on the client beyond layout: the tiles come from shared/quickCommand.ts.
 */
import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, ChevronDown, Crosshair, Hammer, History, Landmark, Package, Zap } from "lucide-react";
import { formatAway, type WelcomeAction } from "@shared/commanderMemory";
import { buildQuickCommand, type QuickTile, type QuickTileId } from "@shared/quickCommand";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useCommanderMemories, useQuickCommandBriefing } from "@/hooks/useTerritory";
import { cn } from "@/lib/utils";

const ICONS: Record<QuickTileId, React.ReactNode> = {
  collect: <Package className="h-5 w-5" />,
  threats: <AlertTriangle className="h-5 w-5" />,
  construction: <Hammer className="h-5 w-5" />,
  territory: <Landmark className="h-5 w-5" />,
  battle: <Crosshair className="h-5 w-5" />,
  history: <History className="h-5 w-5" />,
};

const TONE: Record<QuickTile["urgency"], string> = {
  alert: "border-red-400/50 bg-red-950/40 text-red-50",
  ready: "border-amber-300/40 bg-amber-400/10 text-amber-50",
  info: "border-cyan-300/25 bg-cyan-500/10 text-cyan-50",
  idle: "border-slate-600/30 bg-slate-900/40 text-slate-300",
};

export type TileTap =
  | { type: "toggle"; next: QuickTileId | null }
  | { type: "run"; run: QuickCommandRun }
  | { type: "none" };

/** What tapping a tile does, given which list is open. Pure, so it is tested without a DOM. */
export function resolveTileTap(tile: QuickTile, openId: QuickTileId | null): TileTap {
  switch (tile.target.kind) {
    case "expand": return { type: "toggle", next: openId === tile.id ? null : tile.id };
    case "action": return { type: "run", run: { kind: "action", action: tile.target.action } };
    case "open_commander": return { type: "run", run: { kind: "open_commander" } };
    default: return { type: "none" };
  }
}

/** Pure view, exported for tests. */
export function QuickCommandView({ title, subtitle, tiles, onRun, onClose }: {
  title: string;
  subtitle: string;
  tiles: QuickTile[];
  onRun: (run: QuickCommandRun) => void;
  onClose: () => void;
}) {
  const [open, setOpen] = useState<QuickTileId | null>(null);
  return (
    <div data-testid="quick-command" className="space-y-3">
      <header className="space-y-0.5">
        <p className="flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-[0.25em] text-cyan-300/80"><Zap className="h-3 w-3" />Quick Command</p>
        <h2 className="font-display text-lg uppercase tracking-wider text-cyan-100">{title}</h2>
        <p className="text-xs text-slate-400">{subtitle}</p>
      </header>
      <ul className="space-y-2">
        {tiles.map((tile) => {
          const acts = tile.target.kind !== "none";
          const expanded = open === tile.id && tile.lines.length > 0;
          return (
            <li key={tile.id}>
              <button
                type="button"
                data-testid={`quick-tile-${tile.id}`}
                data-urgency={tile.urgency}
                disabled={!acts}
                aria-expanded={tile.target.kind === "expand" ? expanded : undefined}
                onClick={() => {
                  const tap = resolveTileTap(tile, open);
                  if (tap.type === "toggle") setOpen(tap.next);
                  else if (tap.type === "run") onRun(tap.run);
                }}
                className={cn(
                  "flex min-h-14 w-full items-center gap-3 rounded-lg border px-3 py-2 text-left transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-300 disabled:cursor-default",
                  TONE[tile.urgency],
                  acts && "hover:brightness-125",
                )}
              >
                <span className="shrink-0" aria-hidden>{ICONS[tile.id]}</span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[11px] font-mono uppercase tracking-[0.15em] opacity-80">{tile.title}</span>
                  <span data-testid={`quick-summary-${tile.id}`} className="block text-sm font-semibold leading-snug">{tile.summary}</span>
                </span>
                {tile.count > 0 && <span className="shrink-0 rounded-full bg-black/30 px-2 py-0.5 font-mono text-xs">{tile.count}</span>}
                {tile.target.kind === "expand" && <ChevronDown className={cn("h-4 w-4 shrink-0 transition-transform", expanded && "rotate-180")} aria-hidden />}
              </button>
              {expanded && (
                <ul data-testid={`quick-lines-${tile.id}`} className="mt-1 space-y-0.5 rounded-lg border border-slate-600/30 bg-slate-900/60 px-3 py-2 text-xs text-slate-100">
                  {tile.lines.map((l, i) => <li key={i}>{l}</li>)}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
      <button type="button" data-testid="quick-close" onClick={onClose} className="min-h-11 w-full rounded-lg px-3 py-2 text-xs uppercase tracking-wider text-slate-400 hover:text-slate-200">
        Back to the planet
      </button>
    </div>
  );
}

export type QuickCommandRun =
  | { kind: "action"; action: WelcomeAction }
  | { kind: "open_commander" };

export function QuickCommand({ playerId, open, onClose, onRun }: {
  playerId: string | undefined;
  open: boolean;
  onClose: () => void;
  onRun: (run: QuickCommandRun) => void;
}) {
  const queryClient = useQueryClient();
  // A closed sheet keeps nothing: collecting, building or an attack changes the report, and reopening must never
  // flash the numbers from before the action.
  useEffect(() => { if (!open) queryClient.removeQueries({ queryKey: ["commander-welcome", "quick"] }); }, [open, queryClient]);
  const report = useQuickCommandBriefing(playerId, open);
  const memories = useCommanderMemories(playerId, { enabled: open && report.isSuccess, staleTime: 0 });
  const briefing = report.data?.briefing;
  const now = Date.now();
  const tiles = briefing ? buildQuickCommand(briefing, memories.data?.memories ?? [], now) : [];
  const title = briefing?.commanderName ? `${briefing.commanderName} reporting` : "Your Commander reports";
  const subtitle = briefing ? `Since your last report · away ${formatAway(briefing.awayMs)}` : "";

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      <DialogContent className="max-h-[90dvh] w-[calc(100vw-1.5rem)] max-w-md overflow-y-auto border-cyan-300/20 bg-slate-950/95 p-4 sm:p-5">
        <DialogTitle className="sr-only">Quick Command</DialogTitle>
        <DialogDescription className="sr-only">Your Commander's report and one-tap actions.</DialogDescription>
        {report.isError ? (
          <div data-testid="quick-error" className="space-y-3 py-4 text-center text-sm text-slate-200">
            <p>Your Commander could not be reached.</p>
            <button type="button" onClick={() => void report.refetch()} className="min-h-11 rounded-lg border border-cyan-300/40 px-4 text-xs uppercase tracking-wider text-cyan-100">Try again</button>
          </div>
        ) : !briefing ? (
          <p data-testid="quick-loading" className="py-8 text-center text-xs font-mono uppercase tracking-[0.2em] text-slate-400">Contacting your Commander…</p>
        ) : (
          <QuickCommandView
            title={title}
            subtitle={subtitle}
            tiles={tiles}
            onClose={onClose}
            onRun={onRun}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
