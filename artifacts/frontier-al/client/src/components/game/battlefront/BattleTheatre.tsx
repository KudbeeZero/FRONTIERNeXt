/**
 * One battle, from either side. While it runs: the clock, what was committed, and what a defender can still do.
 * After the server resolves it: the recorded sequence, then the debrief. Nothing here decides or predicts a result.
 */
import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { FastForward, Pause, Play, RotateCcw, Volume2, VolumeX, X } from "lucide-react";
import { navigate } from "wouter/use-browser-location";
import { apiRequest } from "@/lib/queryClient";
import { serverNow } from "@/lib/serverClock";
import { useToast } from "@/hooks/use-toast";
import { useCollectAll } from "@/hooks/useGameState";
import { usePrefersReducedMotion } from "@/hooks/usePrefersReducedMotion";
import { buildSequenceFromReplay, fortificationLevel, type ReplayRecordLike } from "@/lib/battle/sequenceFromReplay";
import { defenderOptions, haulText, plunder, withIntel } from "@/lib/battlefront/situation";
import { sideColors } from "@/lib/battlefront/sideColors";
import { cameraDirectorAt } from "@/lib/battle/cameraDirector";
import { beatSound } from "@/lib/battle/beatSound";
import { playBeatSpec } from "@/lib/battle/battleSoundPlayer";
import { useVisualPrefs } from "@/hooks/useVisualPrefs";
import { setVisualPref } from "@/lib/globe/visualPrefs";
import { readDraft, writeDraft } from "@/hooks/usePlannerDraft";
import { attackReadiness, usePersonalCommander } from "@/lib/personalCommander";
import { useTargetIntel } from "@/lib/battlefront/useTargetIntel";
import { debriefFor, nextActions, pendingState, sideOf, type NextAction, type ReplayFacts } from "@/lib/battlefront/timeline";
import { Button } from "@/components/ui/button";
import type { Battle, LandParcel, Player } from "@shared/schema";
import { formatCountdown } from "../commander/shared";
import { BattleStage } from "./BattleStage";

export interface BattleTheatreProps {
  battle: Battle;
  viewer: Player;
  players: Player[];
  parcels: LandParcel[];
  onClose: () => void;
  /** Take the battle's launch plot as the new objective. */
  onCounter: (parcelId: string) => void;
}

const Row = ({ label, value }: { label: string; value: React.ReactNode }) => <div className="flex justify-between gap-4 border-b border-border/30 py-1"><span className="text-muted-foreground">{label}</span><span className="text-right font-mono">{value}</span></div>;
const SPEEDS = [1, 2, 4];

export function BattleTheatre({ battle, viewer, players, parcels, onClose, onCounter }: BattleTheatreProps) {
  const target = parcels.find((p) => p.id === battle.targetParcelId), source = parcels.find((p) => p.id === battle.sourceParcelId);
  const nameOf = (id: string | null | undefined) => players.find((p) => p.id === id)?.name;
  const attackerName = nameOf(battle.attackerId) ?? "Attacker", defenderName = nameOf(battle.defenderId) ?? "Garrison";
  const side = sideOf(battle, viewer.id);
  const resolved = battle.status === "resolved";
  const [clock, setClock] = useState(() => serverNow());
  useEffect(() => { if (resolved) return; const t = setInterval(() => setClock(serverNow()), 1_000); return () => clearInterval(t); }, [resolved]);

  const replay = useQuery<ReplayRecordLike & ReplayFacts>({
    queryKey: ["/api/battle/replay", battle.id],
    enabled: resolved,
    retry: 3,
    queryFn: async () => (await apiRequest("GET", `/api/battle/replay/${battle.id}`)).json(),
  });
  const sequence = useMemo(() => replay.data && buildSequenceFromReplay(replay.data, {
    troopsCommitted: battle.troopsCommitted, hasCommander: !!battle.commanderId, improvements: target?.improvements,
    source: source && { lat: source.lat, lng: source.lng }, target: target && { lat: target.lat, lng: target.lng },
  }), [replay.data, battle.id]);

  const still = usePrefersReducedMotion();
  const [elapsed, setElapsed] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState(1);
  const length = sequence?.durationMs ?? 0;
  const at = still ? length : Math.min(elapsed, length);
  const over = !!sequence && at >= length;
  useEffect(() => { setElapsed(0); setPlaying(true); }, [battle.id]);
  useEffect(() => {
    if (!sequence || !playing || over) return;
    let last = performance.now(), frame = requestAnimationFrame(function step(now) { setElapsed((e) => e + (now - last) * speed); last = now; frame = requestAnimationFrame(step); });
    return () => cancelAnimationFrame(frame);
  }, [sequence, playing, speed, over]);

  const beat = sequence ? [...sequence.beats].reverse().find((b) => at >= b.startMs) ?? sequence.beats[0] : null;
  const transit = sequence?.beats.find((b) => b.kind === "transit");
  const live = pendingState(battle, clock);
  const travel = beat && transit ? (at - transit.startMs) / transit.durationMs : live.progress;

  const sound = useVisualPrefs().battleSound;
  useEffect(() => {
    const cue = sound && playing && !over && beat ? beatSound(beat.kind) : null;
    if (cue) playBeatSpec(cue);
  }, [beat?.kind, sound]);

  // When the commander who led this raid can lead again, if the game says they are still away.
  const personal = usePersonalCommander(viewer.id).data?.commander ?? null;
  const officerBack = viewer.commanders?.find((c) => c.id === battle.commanderId)?.lockedUntil ?? null;
  const own = attackReadiness({ officerCount: viewer.commanders?.length ?? 0, personalCommander: personal, playerId: viewer.id, battles: [battle], now: clock });
  const personalBack = own.kind === "personal" && own.lead.state === "locked" ? clock + own.lead.lockRemainingMs : null;
  const backAt = officerBack && officerBack > clock ? officerBack : personalBack;
  const act = (action: NextAction) => {
    if (action.kind === "again") return onCounter(action.plot);
    // GameLayout restores the selected plot from this draft.
    if (action.kind === "rebuild") writeDraft({ selectedParcelId: action.plot, plannerSourceParcelId: readDraft()?.plannerSourceParcelId ?? null });
    navigate("/game");
  };

  const collect = useCollectAll();
  const { toast } = useToast();
  const debrief = replay.data && over ? debriefFor(replay.data, battle, viewer.id) : null;
  const intel = useTargetIntel();
  const stored = target ? plunder(withIntel(target, viewer.id, intel)) : null;
  const factionOf = (id: string | null | undefined, plot: LandParcel | undefined) => plot?.effectiveFaction ?? players.find((p) => p.id === id)?.playerFactionId ?? nameOf(id);
  const colors = sideColors(factionOf(battle.attackerId, source), factionOf(battle.defenderId, target));
  // Until the playback ends the stage shows the powers stored at launch; after it, the recorded ones, roll included.
  const recorded = over ? replay.data : undefined;

  return (
    <div className="flex h-full min-h-0 flex-col bg-[#030712]" data-testid="battle-theatre">
      <div className="flex items-center justify-between gap-3 border-b border-border/40 px-4 py-2">
        <p className="font-display text-sm uppercase tracking-[0.2em]">Plot #{target?.plotId ?? "?"} · {side === "defender" ? "You are under attack" : side === "attacker" ? "Your raid" : "Battle"}</p>
        <Button size="sm" variant="outline" onClick={onClose} data-testid="battle-theatre-close"><X className="mr-1 h-3 w-3" />Back to map</Button>
      </div>
      <div className="min-h-0 flex-1 p-3">
        <BattleStage
          attacker={{ name: attackerName, color: colors.attacker, power: recorded?.attackerPower ?? battle.attackerPower }}
          defender={{ name: defenderName, color: colors.defender, power: recorded?.defenderPower ?? battle.defenderPower }}
          travel={travel} beat={sequence ? beat!.kind : null} fortLevels={fortificationLevel(target?.improvements)} outcome={sequence?.outcome ?? null}
          biome={target?.biome} improvements={target?.improvements} troops={battle.troopsCommitted}
          beatAge={beat ? at - beat.startMs : 0} camera={sequence ? cameraDirectorAt(sequence, at) : null}
        />
      </div>

      <div className="max-h-[46%] shrink-0 overflow-y-auto border-t border-border/40 p-4 text-xs min-[2200px]:text-base">
        {!resolved && (
          <div className="grid grid-cols-2 gap-6" data-testid="battle-live">
            <div className="space-y-1">
              <p className="font-display text-4xl text-red-300" data-testid="battle-countdown">{live.awaiting ? "Awaiting the result" : formatCountdown(live.remainingMs)}</p>
              <div className="h-2 overflow-hidden rounded bg-muted"><div className="h-full bg-red-400" style={{ width: `${live.progress * 100}%` }} /></div>
              <Row label="Troops committed" value={battle.troopsCommitted} />
              <Row label="Spent" value={`${battle.resourcesBurned.iron} iron · ${battle.resourcesBurned.fuel} fuel${battle.crystalBurned ? ` · ${battle.crystalBurned} crystal` : ""}`} />
              <p className="text-muted-foreground">The powers were fixed at launch. The server reveals the result when the clock runs out.</p>
            </div>
            <div className="space-y-2">
              {side === "defender" && target ? defenderOptions(target, viewer, battle, clock).map((o) => (
                <div key={o.kind} className="rounded border border-border/60 p-2">
                  <p className="font-display uppercase tracking-wide">{o.title}</p>
                  <p className="text-muted-foreground">{o.effect}</p>
                  {o.kind === "collect" && (
                    <Button size="sm" className="mt-1" disabled={collect.isPending} data-testid="battle-collect" onClick={() => collect.mutate(viewer.id, {
                      onSuccess: () => toast({ title: "Stores collected", description: "Every one of your plots was emptied into your inventory." }),
                      onError: (e) => toast({ title: "Not collected", description: e.message, variant: "destructive" }),
                    })}>Collect all stores</Button>
                  )}
                  {o.kind === "counter" && o.available && source && <Button size="sm" variant="outline" className="mt-1" onClick={() => onCounter(source.id)}>Target their plot #{source.plotId}</Button>}
                </div>
              )) : (
                <>
                  <Row label="Stored at the target now" value={haulText(stored) || "nothing to take"} />
                  <p className="text-muted-foreground">If the raid succeeds you take 30% (rounded down) of what is stored when it ends. The defender can still collect first.</p>
                </>
              )}
            </div>
          </div>
        )}

        {resolved && replay.isLoading && <p className="text-muted-foreground">Fetching the record…</p>}
        {resolved && replay.isError && <p className="text-amber-300">The record of this battle is not available. {battle.outcome === "attacker_wins" ? "The attacker won." : battle.outcome === "defender_wins" ? "The defender held." : ""}</p>}
        {sequence && !over && beat && <p className="text-center font-display text-base uppercase tracking-[0.2em]" aria-live="polite">{beat.caption}</p>}
        {sequence && (
          <div className="my-2 flex items-center justify-center gap-2" data-testid="battle-controls">
            <Button size="sm" variant="outline" aria-label={playing ? "Pause" : "Play"} disabled={over} onClick={() => setPlaying((p) => !p)}>{playing && !over ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}</Button>
            <Button size="sm" variant="outline" onClick={() => setSpeed(SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length])}>{speed}×</Button>
            <Button size="sm" variant="outline" disabled={over} onClick={() => setElapsed(length)} data-testid="battle-skip"><FastForward className="mr-1 h-3 w-3" />Skip</Button>
            <Button size="sm" variant="outline" disabled={still} onClick={() => { setElapsed(0); setPlaying(true); }}><RotateCcw className="mr-1 h-3 w-3" />Replay</Button>
            <Button size="sm" variant="outline" aria-pressed={sound} onClick={() => setVisualPref("battleSound", !sound)} data-testid="battle-sound">{sound ? <Volume2 className="mr-1 h-3 w-3" /> : <VolumeX className="mr-1 h-3 w-3" />}Sound {sound ? "on" : "off"}</Button>
          </div>
        )}
        {debrief && (
          <div className="grid grid-cols-2 gap-6" data-testid="battle-debrief">
            <div className="col-span-2 flex flex-wrap items-center gap-2" data-testid="battle-next">
              <span className="font-display uppercase tracking-wide text-muted-foreground">Next</span>
              {nextActions({ side, won: debrief.won, target, commanderBackAt: backAt }).map((a) => (
                <Button key={a.kind} size="sm" variant={a.kind === "planet" ? "outline" : "default"} onClick={() => act(a)}>
                  {a.label}{a.kind === "again" && a.availableAt ? ` · commander back in ${formatCountdown(a.availableAt - clock)}` : ""}
                </Button>
              ))}
            </div>
            <div>
              <p className={`font-display text-2xl uppercase tracking-widest ${debrief.won === false ? "text-red-300" : "text-emerald-300"}`}>{debrief.title}</p>
              <Row label={`Attack power after the ${replay.data!.randFactor >= 0 ? "+" : ""}${replay.data!.randFactor}% roll`} value={replay.data!.attackerPower.toFixed(2)} />
              <Row label="Defence power" value={replay.data!.defenderPower.toFixed(2)} />
              <Row label="Committed by the attacker" value={`${battle.troopsCommitted} troops · ${battle.resourcesBurned.iron} iron · ${battle.resourcesBurned.fuel} fuel${battle.crystalBurned ? ` · ${battle.crystalBurned} crystal` : ""}`} />
              <Row label="Taken from the plot" value={haulText(debrief.spoils) || "nothing"} />
              {debrief.influenceDamage !== null && <Row label="Influence damage" value={debrief.influenceDamage} />}
              {replay.data!.outcome === "attacker_wins" && <p className="mt-1 text-muted-foreground">The plot keeps its owner. Its defence level was halved, never below 1, and the owner's plots within about 5 degrees lose 1 defence.</p>}
              {side === "defender" && (viewer.attackCooldownUntil ?? 0) > clock && <p className="text-amber-300">Current attack cooldown: {formatCountdown(viewer.attackCooldownUntil! - clock)}</p>}
              {side === "defender" && (viewer.moraleDebuffUntil ?? 0) > clock && <p className="text-amber-300">Current morale penalty: {formatCountdown(viewer.moraleDebuffUntil! - clock)}</p>}
            </div>
            <div>
              <p className="font-display uppercase tracking-wide text-muted-foreground">Server battle log</p>
              <ol className="space-y-1">{debrief.lines.map((l, i) => <li key={i} className="font-mono">{l}</li>)}</ol>
              <p className="mt-2 text-muted-foreground">These rules have no casualties or experience points.</p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
