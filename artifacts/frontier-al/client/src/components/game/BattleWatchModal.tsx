import { resolveApiUrl } from "@/lib/queryClient";
import { useState, useEffect, useMemo } from "react";
import { Swords, Shield, Zap, Skull, Clock, Trophy, X } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Progress } from "@/components/ui/progress";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { Battle, Player, CommanderAvatar, LandParcel } from "@shared/schema";
import { COMMANDER_INFO } from "@shared/schema";
import { BattleSequenceTimeline } from "./BattleSequenceTimeline";
import { buildSequenceFromReplay, fortificationLevel } from "@/lib/battle/sequenceFromReplay";
import { sideColors } from "@/lib/battlefront/sideColors";
import { BattleStage } from "./battlefront/BattleStage";
import { shouldPlayBattleCinematics } from "@/lib/battle/cinematicsEnabled";
import { useVisualPrefs } from "@/hooks/useVisualPrefs";
import { usePrefersReducedMotion } from "@/hooks/usePrefersReducedMotion";

interface ReplayLog {
  phase: string;
  message: string;
}

interface BattleReplay {
  attackerName?: string;
  defenderName?: string;
  plotId?: number;
  biome?: string;
  attackerPower: number;
  defenderPower: number;
  randFactor: number;
  outcome: "attacker_wins" | "defender_wins";
  pillagedIron: number;
  pillagedFuel: number;
  pillagedCrystal: number;
  resolvedAt: number;
  log: ReplayLog[];
}

// ── Component ──────────────────────────────────────────────────────────────

interface BattleWatchModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  battle: Battle | null;
  players: Player[];
  targetParcel?: LandParcel | null;
  sourceParcel?: LandParcel | null;
}

export function BattleWatchModal({ open, onOpenChange, battle, players, targetParcel, sourceParcel }: BattleWatchModalProps) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!open) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [open]);

  const [replay, setReplay] = useState<BattleReplay | null>(null);
  const [replayLoading, setReplayLoading] = useState(false);

  useEffect(() => {
    if (!open || !battle || battle.status !== "resolved") {
      setReplay(null);
      return;
    }
    setReplayLoading(true);
    fetch(resolveApiUrl(`/api/battle/replay/${battle.id}`))
      .then((r) => r.ok ? r.json() : null)
      .then((data) => setReplay(data))
      .catch(() => setReplay(null))
      .finally(() => setReplayLoading(false));
  }, [open, battle?.id, battle?.status]);

  // Null-safe resolved flag — declared before the `!battle` guard so the hooks
  // below always run (Rules of Hooks: hook count must be stable across renders;
  // a hook after an early return crashes the tree → black screen).
  const isResolved = battle?.status === "resolved";

  // Resolved battles play the REAL deterministic sequence (engine-derived).
  // Memoised so the 1s `now` tick doesn't reset the timeline's playhead.
  // Hoisted ABOVE the `!battle` guard; bails internally when data is absent.
  const sequence = useMemo(() => {
    if (!battle || !isResolved || !replay) return null;
    const atkName = players.find((p) => p.id === battle.attackerId)?.name ?? "Attacker";
    const defName = players.find((p) => p.id === battle.defenderId)?.name ?? "Defender";
    return buildSequenceFromReplay(
      {
        battleId: battle.id,
        attackerName: replay.attackerName ?? atkName,
        defenderName: replay.defenderName ?? defName,
        attackerPower: replay.attackerPower,
        defenderPower: replay.defenderPower,
        randFactor: replay.randFactor,
        outcome: replay.outcome,
        plotId: replay.plotId,
        biome: replay.biome ?? targetParcel?.biome,
        pillagedIron: replay.pillagedIron,
        pillagedFuel: replay.pillagedFuel,
        pillagedCrystal: replay.pillagedCrystal,
      },
      {
        troopsCommitted: battle.troopsCommitted,
        hasCommander: !!battle.commanderId,
        improvements: targetParcel?.improvements,
        source: sourceParcel
          ? { lat: sourceParcel.lat, lng: sourceParcel.lng }
          : undefined,
        target: targetParcel
          ? { lat: targetParcel.lat, lng: targetParcel.lng }
          : undefined,
      },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isResolved, replay, battle?.id, sourceParcel, targetParcel]);

  // Respect the cinematics toggle + OS reduced-motion: animate the timeline only
  // when allowed; otherwise show the beats as a static list (no playhead motion).
  const cinematicsOn = shouldPlayBattleCinematics(useVisualPrefs().battleCinematics, usePrefersReducedMotion());

  if (!battle) return null;

  const attacker = players.find((p) => p.id === battle.attackerId);
  const defender = players.find((p) => p.id === battle.defenderId);
  const attackerName = attacker?.name ?? "Attacker";
  const defenderName = defender?.name ?? "Defender";
  const colors = sideColors(
    sourceParcel?.effectiveFaction ?? attacker?.playerFactionId ?? attackerName,
    targetParcel?.effectiveFaction ?? defender?.playerFactionId ?? defenderName,
  );

  // Find which commander was used
  const usedCommander: CommanderAvatar | undefined = battle.commanderId
    ? attacker?.commanders?.find((c) => c.id === battle.commanderId)
    : undefined;

  const elapsed = now - battle.startTs;
  const totalDuration = battle.resolveTs - battle.startTs;
  const progress = Math.min(100, (elapsed / totalDuration) * 100);
  const remaining = Math.max(0, battle.resolveTs - now);
  const timerExpired = now >= battle.resolveTs;

  const formatTime = (ms: number) => {
    const m = Math.floor(ms / 60000);
    const s = Math.floor((ms % 60000) / 1000);
    return `${m}:${s.toString().padStart(2, "0")}`;
  };

  const attackerWins = battle.outcome === "attacker_wins";
  const defenderWins = battle.outcome === "defender_wins";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-full max-w-2xl max-h-[92vh] flex flex-col backdrop-blur-md p-0 gap-0 overflow-hidden">
        {/* Header */}
        <DialogHeader className="px-6 pt-5 pb-0">
          <DialogTitle className="font-display text-xl uppercase tracking-wide flex items-center gap-2">
            <Swords className={cn("w-5 h-5", !timerExpired && "text-destructive animate-pulse", timerExpired && "text-muted-foreground")} />
            {isResolved ? "Battle Resolved" : timerExpired ? "Awaiting Resolution..." : "Battle Live"}
          </DialogTitle>
        </DialogHeader>

        <div className="flex flex-col gap-4 p-6 overflow-y-auto flex-1">
          {/* VS Panel */}
          <div className="grid grid-cols-3 items-center gap-3 p-4 bg-card border border-border rounded-md">
            <div className="text-center space-y-1 min-w-0">
              <p className="font-display text-xs uppercase tracking-wide text-muted-foreground">Attacker</p>
              <p className="font-display text-sm font-bold text-primary truncate max-w-[90px] sm:max-w-full mx-auto">{attackerName}</p>
              {usedCommander && (
                <Badge variant="outline" className="text-[9px] gap-1">
                  {usedCommander.tier === "sentinel" && <Shield className="w-2.5 h-2.5 text-blue-400" />}
                  {usedCommander.tier === "phantom" && <Zap className="w-2.5 h-2.5 text-purple-400" />}
                  {usedCommander.tier === "reaper" && <Skull className="w-2.5 h-2.5 text-red-400" />}
                  {usedCommander.name}
                </Badge>
              )}
              <p className="font-mono text-xl sm:text-2xl font-bold text-primary">{Math.round(battle.attackerPower)}</p>
              <p className="text-[10px] text-muted-foreground uppercase tracking-wide">Power</p>
            </div>

            <div className="flex flex-col items-center gap-1">
              <Swords className="w-8 h-8 text-destructive" />
              <span className="font-display text-xs text-muted-foreground">VS</span>
              <span className="font-display text-[10px] uppercase text-muted-foreground">Plot #{targetParcel?.plotId ?? "?"}</span>
            </div>

            <div className="text-center space-y-1 min-w-0">
              <p className="font-display text-xs uppercase tracking-wide text-muted-foreground">Defender</p>
              <p className="font-display text-sm font-bold text-destructive truncate max-w-[90px] sm:max-w-full mx-auto">{defenderName}</p>
              <div className="h-5" />
              <p className="font-mono text-xl sm:text-2xl font-bold text-destructive">{Math.round(battle.defenderPower)}</p>
              <p className="text-[10px] text-muted-foreground uppercase tracking-wide">Power</p>
            </div>
          </div>

          {/* Timer */}
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between text-xs gap-y-1">
              <span className="text-muted-foreground flex items-center gap-1">
                <Clock className="w-3 h-3" />
                {isResolved ? "Complete" : timerExpired ? "Processing..." : "Battle progress"}
              </span>
              <span className="font-mono text-muted-foreground">
                {isResolved || timerExpired ? "—" : formatTime(remaining) + " remaining"}
              </span>
            </div>
            <Progress
              value={progress}
              className={cn("h-2", isResolved && attackerWins && "[&>div]:bg-primary", isResolved && defenderWins && "[&>div]:bg-destructive")}
            />
          </div>

          {/* Running: only what the server has said. Nothing happens on screen that it did not report. */}
          {!isResolved && (
            <div className="space-y-2" data-testid="battle-watch-live">
              <div className="h-56">
                <BattleStage
                  attacker={{ name: attackerName, color: colors.attacker, power: battle.attackerPower }}
                  defender={{ name: defenderName, color: colors.defender, power: battle.defenderPower }}
                  travel={progress / 100} beat={null} fortLevels={fortificationLevel(targetParcel?.improvements)} outcome={null}
                  biome={targetParcel?.biome} improvements={targetParcel?.improvements} troops={battle.troopsCommitted}
                />
              </div>
              <p className="text-xs text-muted-foreground">
                {battle.troopsCommitted} troops committed · {battle.resourcesBurned.iron} iron · {battle.resourcesBurned.fuel} fuel{battle.crystalBurned ? ` · ${battle.crystalBurned} crystal` : ""}.
                The powers were fixed at launch. The server reveals the result when the clock runs out.
              </p>
            </div>
          )}

          {/* Resolved: the sequence built from the server's record. */}
          {isResolved && (
            <div className="border border-border rounded-md overflow-hidden min-h-[140px]">
              <div className="px-3 py-2 border-b border-border bg-muted/30">
                <p className="text-[10px] font-display uppercase tracking-wide text-muted-foreground">Battle Sequence</p>
              </div>
              <div className="p-3 space-y-2 max-h-48 sm:max-h-64 overflow-y-auto">
                {sequence && cinematicsOn && <BattleSequenceTimeline seq={sequence} />}
                {sequence && !cinematicsOn && (
                  <div className="space-y-1.5" data-testid="battle-sequence-static">
                    {sequence.beats.map((b) => (
                      <div key={b.kind} className="text-xs text-muted-foreground leading-snug">• {b.caption}</div>
                    ))}
                  </div>
                )}
                {!sequence && (
                  <p className="text-xs text-muted-foreground text-center py-6 italic">
                    {replayLoading ? "Loading battle sequence…" : "The record of this battle is not available"}
                  </p>
                )}
              </div>
            </div>
          )}

          {/* Real replay log — shown when Redis replay is available */}
          {battle.status === "resolved" && (
            <div className="mt-3 border border-border rounded-md p-3 space-y-1.5 bg-card/50">
              <p className="font-display text-xs uppercase tracking-wide text-muted-foreground mb-2">
                Battle Analysis
              </p>
              {replayLoading && (
                <p className="text-xs text-muted-foreground">Loading analysis...</p>
              )}
              {!replayLoading && replay && replay.log.map((entry, i) => (
                <div key={i} className="text-xs text-muted-foreground font-mono leading-relaxed">
                  <span className="text-primary/60 mr-2">[{entry.phase}]</span>
                  {entry.message}
                </div>
              ))}
              {!replayLoading && replay && (replay.pillagedIron > 0 || replay.pillagedFuel > 0 || replay.pillagedCrystal > 0) && (
                <div className="text-xs text-amber-400 mt-1">
                  Pillaged: {replay.pillagedIron} iron · {replay.pillagedFuel} fuel · {replay.pillagedCrystal} crystal
                </div>
              )}
              {!replayLoading && !replay && battle.status === "resolved" && (
                <p className="text-xs text-muted-foreground italic">
                  The record of this battle is not available
                </p>
              )}
            </div>
          )}

          {/* Outcome Banner */}
          {isResolved && battle.outcome && (
            <div
              className={cn(
                "p-4 sm:p-5 rounded-md text-center border space-y-1",
                attackerWins ? "bg-primary/10 border-primary/40" : "bg-destructive/10 border-destructive/40",
              )}
            >
              <div className="flex items-center justify-center gap-2">
                <Trophy className={cn("w-5 h-5 sm:w-6 sm:h-6", attackerWins ? "text-primary" : "text-destructive")} />
                <p className={cn("font-display text-xl sm:text-2xl uppercase tracking-widest", attackerWins ? "text-primary" : "text-destructive")}>
                  {attackerWins ? "Attack succeeded" : "Defence held"}
                </p>
              </div>
              <p className="text-sm text-muted-foreground">
                 {attackerWins
                   ? `${attackerName} defeated the defenses`
                   : `${defenderName} repelled the attack`}
              </p>
            </div>
          )}

          {timerExpired && !isResolved && (
            <div className="p-3 rounded-md text-center border border-border bg-muted/20">
              <p className="text-xs text-muted-foreground">Waiting for server to resolve battle...</p>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-6 pb-4 sm:pb-5">
          <Button variant="outline" onClick={() => onOpenChange(false)} className="w-full font-display uppercase tracking-wide">
            <X className="w-4 h-4 mr-2" />
            Close
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
