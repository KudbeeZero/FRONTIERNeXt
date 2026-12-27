/** The orders that belong to a plot, shown beside it on the map. */
import { Shield, Swords } from "lucide-react";
import { Button } from "@/components/ui/button";

const card = "w-64 rounded-lg border bg-slate-950/95 p-3 text-xs shadow-xl min-[2200px]:w-80 min-[2200px]:text-sm";

export function TargetCallout({ plotId, holder, chance, cost, ready, reason, onLaunch }: { plotId: number; holder: string; chance: number | null; cost: string; ready: boolean; reason: string; onLaunch: () => void }) {
  return (
    <div className={`${card} border-red-400/70`} data-testid="map-card">
      <p className="flex items-baseline justify-between gap-2"><span className="font-display text-base uppercase text-red-300">Plot #{plotId}</span><span className="truncate text-slate-300">{holder}</span></p>
      <p className="mt-1 flex justify-between gap-2"><span className="text-slate-300">Server forecast</span><span className="font-mono text-cyan-200">{chance === null ? "calculating…" : `${Math.round(chance * 100)}% to win`}</span></p>
      <p className="flex justify-between gap-2"><span className="text-slate-300">Spent at launch</span><span className="text-right font-mono">{cost}</span></p>
      <p className="mt-1 text-amber-300">Spent win or lose; your commander is away 12 hours.</p>
      {!ready && <p className="mt-1 text-amber-300" data-testid="callout-why">{reason}</p>}
      <Button className="mt-2 w-full font-display uppercase tracking-wide" variant={ready ? "destructive" : "outline"} disabled={!ready} onClick={onLaunch} data-testid="callout-launch">
        <Swords className="mr-2 h-4 w-4" />Launch attack
      </Button>
    </div>
  );
}

export function DefendCallout({ plotId, left, onOpen }: { plotId: number; left: string; onOpen: () => void }) {
  return (
    <div className={`${card} border-red-500`} data-testid="map-card">
      <p className="flex items-baseline justify-between gap-2"><span className="font-display text-base uppercase text-red-300">Plot #{plotId} is under attack</span></p>
      <p className="mt-1 font-mono text-slate-200">Resolves in {left}</p>
      <Button className="mt-2 w-full font-display uppercase tracking-wide" variant="destructive" onClick={onOpen} data-testid="callout-defend">
        <Shield className="mr-2 h-4 w-4" />Open the defence
      </Button>
    </div>
  );
}
