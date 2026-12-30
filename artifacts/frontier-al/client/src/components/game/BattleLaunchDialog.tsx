import { useEffect, useReducer, useRef, useState } from "react";
import { Swords, Crosshair, ShieldAlert } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { BattlePlanner } from "./BattlePlanner";
import { launchReducer, IDLE } from "@/lib/launchSequence";
import { readDraft, writeDraft } from "@/hooks/usePlannerDraft";
import { resolveInitialSource } from "@/lib/plannerPageState";
import type { Battle, LandParcel, Player } from "@shared/schema";

type AttackArgs = [troops: number, iron: number, fuel: number, crystal: number, commanderId?: string, sourceParcelId?: string];

export interface BattleLaunchDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  player: Player;
  allParcels: LandParcel[];
  ownerName?: (id: string) => string | undefined;
  ownedParcels: LandParcel[];
  selectedParcel: LandParcel | null;
  battles: Battle[];
  onSelectTarget: (id: string) => void;
  /** Sends the attack order (the existing launch path). The parent closes this dialog on success. */
  onAttack: (...args: AttackArgs) => void;
  isAttacking: boolean;
  onOpenMap?: () => void;
}

/**
 * The battle screen: one centered window that walks the player through the attack (target, origin,
 * Commander, forces, review, launch) with the full-width planner, then a 3-2-1 launch countdown the
 * player can abort. Every attack button in the game opens this window.
 */
export function BattleLaunchDialog({
  open, onOpenChange, player, allParcels, ownerName, ownedParcels, selectedParcel, battles,
  onSelectTarget, onAttack, isAttacking, onOpenMap,
}: BattleLaunchDialogProps) {
  const [phase, dispatch] = useReducer(launchReducer, IDLE);
  const pending = useRef<AttackArgs | null>(null);
  const sawAttacking = useRef(false);

  const [sourceParcelId, setSourceParcelId] = useState<string | null>(null);
  const [troops, setTroops] = useState(1);
  const [extraIron, setExtraIron] = useState(0);
  const [extraFuel, setExtraFuel] = useState(0);
  const [extraCrystal, setExtraCrystal] = useState(0);

  // Each time the window opens: start from the saved origin (or the first owned plot) and a clean sequence.
  useEffect(() => {
    if (!open) { dispatch({ type: "reset" }); pending.current = null; return; }
    setSourceParcelId((cur) => cur && ownedParcels.some((p) => p.id === cur)
      ? cur
      : resolveInitialSource(ownedParcels, readDraft()?.plannerSourceParcelId));
  }, [open, ownedParcels]);

  // Countdown: one tick per second.
  useEffect(() => {
    if (phase.kind !== "countdown") return;
    const t = setTimeout(() => dispatch({ type: "tick" }), 1000);
    return () => clearTimeout(t);
  }, [phase]);

  // Fire exactly once when the countdown ends.
  useEffect(() => {
    if (phase.kind !== "firing" || !pending.current) return;
    const args = pending.current;
    pending.current = null;
    sawAttacking.current = false;
    onAttack(...args);
    // If the parent refused before sending (for example, no wallet), nothing starts: return to idle.
    const t = setTimeout(() => { if (!sawAttacking.current) dispatch({ type: "settled" }); }, 1500);
    return () => clearTimeout(t);
  }, [phase, onAttack]);

  // The server answered (success closes the window from the parent; failure lets the player retry).
  useEffect(() => {
    if (isAttacking) { sawAttacking.current = true; return; }
    if (sawAttacking.current) { sawAttacking.current = false; dispatch({ type: "settled" }); }
  }, [isAttacking]);

  const locked = phase.kind === "firing";
  const target = selectedParcel;

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o && locked) return; onOpenChange(o); }}>
      <DialogContent
        data-testid="battle-launch-dialog"
        onEscapeKeyDown={(e) => { if (locked) e.preventDefault(); else if (phase.kind === "countdown") { e.preventDefault(); dispatch({ type: "abort" }); } }}
        onInteractOutside={(e) => { if (phase.kind !== "idle") e.preventDefault(); }}
        className="max-w-3xl w-[calc(100vw-1.5rem)] h-[min(92vh,880px)] p-0 gap-0 flex flex-col overflow-hidden border-red-500/30 bg-slate-950/95 sm:rounded-xl"
      >
        <div className="flex items-center gap-3 px-5 py-4 border-b border-red-500/20 bg-gradient-to-r from-red-950/60 via-slate-950 to-slate-950">
          <div className="grid place-items-center w-10 h-10 rounded-lg border border-red-500/40 bg-red-500/10 shrink-0">
            <Swords className="w-5 h-5 text-red-400" />
          </div>
          <div className="min-w-0">
            <DialogTitle className="font-display uppercase tracking-[0.2em] text-base text-red-300">War Table</DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground truncate">
              {target
                ? `Target: Plot #${target.plotId} · ${target.biome}${target.defenseLevel != null ? ` · Defence ${target.defenseLevel}` : ""}`
                : "Choose a target to plan your attack."}
            </DialogDescription>
          </div>
        </div>

        {ownedParcels.length === 0 && (
          <div className="flex items-center gap-3 px-5 py-3 border-b border-amber-500/30 bg-amber-500/10" data-testid="battle-launch-no-origin">
            <p className="text-xs text-amber-200 flex-1">
              You need a plot to launch an attack from. Claim your first territory, then come back to the War Table.
            </p>
            {onOpenMap && (
              <Button size="sm" variant="outline" className="shrink-0 font-display uppercase tracking-wide text-[10px] border-amber-500/50" onClick={onOpenMap}>
                Find land
              </Button>
            )}
          </div>
        )}

        <div className="relative flex-1 min-h-0">
          <div className="absolute inset-0 overflow-y-auto px-5 py-4">
            <BattlePlanner
              player={player}
              allParcels={allParcels}
              ownerName={ownerName}
              ownedParcels={ownedParcels}
              selectedParcel={selectedParcel}
              onSelectTarget={onSelectTarget}
              sourceParcelId={sourceParcelId}
              onSourceParcelChange={(id) => {
                setSourceParcelId(id);
                const draft = readDraft();
                writeDraft({
                  selectedParcelId: draft?.selectedParcelId ?? selectedParcel?.id ?? null,
                  plannerSourceParcelId: id,
                  selectedCommanderId: draft?.selectedCommanderId ?? null,
                });
              }}
              troops={troops}
              onTroopsChange={setTroops}
              extraIron={extraIron}
              onExtraIronChange={setExtraIron}
              extraFuel={extraFuel}
              onExtraFuelChange={setExtraFuel}
              extraCrystal={extraCrystal}
              onExtraCrystalChange={setExtraCrystal}
              battles={battles}
              onAttack={(...args: AttackArgs) => { pending.current = args; dispatch({ type: "arm" }); }}
              isAttacking={isAttacking || phase.kind !== "idle"}
              onOpenMap={onOpenMap}
            />
          </div>

          {phase.kind !== "idle" && (
            <div
              className="absolute inset-0 z-10 grid place-items-center bg-black/85 backdrop-blur-sm"
              data-testid="battle-launch-sequence"
              role="status"
              aria-live="assertive"
            >
              {phase.kind === "countdown" ? (
                <div className="flex flex-col items-center gap-6 text-center">
                  <p className="font-display uppercase tracking-[0.35em] text-xs text-red-300 flex items-center gap-2">
                    <ShieldAlert className="w-4 h-4" /> Strike authorized
                  </p>
                  <div className="relative grid place-items-center w-40 h-40">
                    <span className="absolute inset-0 rounded-full border-2 border-red-500/60 motion-safe:animate-ping" />
                    <span className="absolute inset-3 rounded-full border border-red-400/40" />
                    <Crosshair className="absolute w-36 h-36 text-red-500/15" />
                    <span key={phase.remaining} className="font-display text-7xl font-bold text-red-400 motion-safe:animate-in motion-safe:zoom-in-50 motion-safe:fade-in-0 duration-300">
                      {phase.remaining}
                    </span>
                  </div>
                  <p className="font-display uppercase tracking-[0.25em] text-sm text-foreground">
                    {target ? `Launching on Plot #${target.plotId}` : "Launching"}
                  </p>
                  <Button
                    variant="outline"
                    className="font-display uppercase tracking-widest border-slate-500/50"
                    onClick={() => dispatch({ type: "abort" })}
                    data-testid="battle-launch-abort"
                  >
                    Abort
                  </Button>
                </div>
              ) : (
                <div className="flex flex-col items-center gap-4 text-center">
                  <Swords className="w-16 h-16 text-red-400 motion-safe:animate-pulse" />
                  <p className="font-display uppercase tracking-[0.3em] text-lg text-red-300">Forces deployed</p>
                  <p className="text-xs text-muted-foreground">Sending your orders to the front…</p>
                </div>
              )}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
