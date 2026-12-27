/** The defence waiting on a plot, shown beside it on the map. The attack's orders card is in CommandTable. */
import { Shield } from "lucide-react";
import { Button } from "@/components/ui/button";

const card = "w-64 rounded-lg border bg-slate-950/95 p-3 text-xs shadow-xl min-[2200px]:w-80 min-[2200px]:text-sm";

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
