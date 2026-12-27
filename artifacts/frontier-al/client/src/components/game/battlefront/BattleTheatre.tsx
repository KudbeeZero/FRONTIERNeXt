/**
 * One battle, from either side. While it runs: the clock, what was committed, and what a defender can still do.
 * After the server resolves it: the recorded sequence, then the debrief. Nothing here decides or predicts a result.
 */
import { useEffect, useMemo, useState, useRef } from "react";
import { FastForward, Pause, Play, RotateCcw, Volume2, VolumeX, X } from "lucide-react";
import { navigate } from "wouter/use-browser-location";
import { serverNow } from "@/lib/serverClock";
import { useToast } from "@/hooks/use-toast";
import { useBuild, useCollectAll } from "@/hooks/useGameState";
import { usePrefersReducedMotion } from "@/hooks/usePrefersReducedMotion";
import { fortificationLevel } from "@/lib/battle/sequenceFromReplay";
import { haulText, plunder, withIntel } from "@/lib/battlefront/situation";
import { sideColors } from "@/lib/battlefront/sideColors";
import { cameraDirectorAt } from "@/lib/battle/cameraDirector";
import { beatSound } from "@/lib/battle/beatSound";
import { playBeatSpec } from "@/lib/battle/battleSoundPlayer";
import { useVisualPrefs } from "@/hooks/useVisualPrefs";
import { setVisualPref } from "@/lib/globe/visualPrefs";
import { readDraft, writeDraft } from "@/hooks/usePlannerDraft";
import { DebriefCard, DefenderOrdersView, NextMovesView, Timeline, span } from "./Briefing";
import { refreshBriefings, useBattleBriefing } from "@/lib/battlefront/useBriefing";
import { useTargetIntel } from "@/lib/battlefront/useTargetIntel";
import { debriefFor, pendingState, placeEvents, sideOf } from "@/lib/battlefront/timeline";
import { Button } from "@/components/ui/button";
import type { Battle, LandParcel, Player } from "@shared/schema";
import { formatCountdown } from "../commander/shared";
import { BattleView } from "./BattleView";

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

/** Keyed here: another battle gets a fresh theatre, with its own wait for a first picture and its own playback. */
export function BattleTheatre(props: BattleTheatreProps) {
  return <Theatre key={props.battle.id} {...props} />;
}

function Theatre({ battle, viewer, players, parcels, onClose, onCounter }: BattleTheatreProps) {
  const target = parcels.find((p) => p.id === battle.targetParcelId), source = parcels.find((p) => p.id === battle.sourceParcelId);
  const nameOf = (id: string | null | undefined) => players.find((p) => p.id === id)?.name;
  const attackerName = nameOf(battle.attackerId) ?? "Attacker", defenderName = nameOf(battle.defenderId) ?? "Garrison";
  const side = sideOf(battle, viewer.id);
  const resolved = battle.status === "resolved";
  const [clock, setClock] = useState(() => serverNow());
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const from = document.activeElement as HTMLElement | null;
    root.current?.focus({ preventScroll: true });
    return () => { if (from?.isConnected) from.focus({ preventScroll: true }); };
  }, []);
  const finished = useRef(false);
  useEffect(() => { if (resolved) return; const t = setInterval(() => setClock(serverNow()), 1_000); return () => clearInterval(t); }, [resolved]);

  const { data: briefing, isError: noBriefing } = useBattleBriefing(battle.id, !resolved);
  // The briefing read while the battle ran has no result yet: ask again the moment it ends.
  useEffect(() => { if (resolved) refreshBriefings(); }, [resolved, battle.id]);
  // The server's record and the beats it built from it. Nothing about the result is worked out here.
  const result = briefing?.battleId === battle.id ? briefing.result : null;
  const sequence = result?.sequence;

  const still = usePrefersReducedMotion();
  const [elapsed, setElapsed] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState(1);
  // Held until the stage has a picture; the timeout keeps a scene that never reports from holding it for good.
  const [drawn, setDrawn] = useState(false);
  const length = sequence?.durationMs ?? 0;
  const at = still ? length : Math.min(elapsed, length);
  const over = !!sequence && at >= length;
  useEffect(() => {
    if (!sequence || !playing || over || !drawn) return;
    let last = performance.now(), frame = requestAnimationFrame(function step(now) { setElapsed((e) => e + (now - last) * speed); last = now; frame = requestAnimationFrame(step); });
    return () => cancelAnimationFrame(frame);
  }, [sequence, playing, speed, over, drawn]);

  // At the end Skip and Pause are disabled; the focus they held would be lost with them.
  useEffect(() => {
    const now = document.activeElement as HTMLButtonElement | null;
    if (over && !finished.current && (!now || now === document.body || now.disabled)) root.current?.focus({ preventScroll: true });
    finished.current = over;
  }, [over]);

  const beat = sequence ? [...sequence.beats].reverse().find((b) => at >= b.startMs) ?? sequence.beats[0] : null;
  const transit = sequence?.beats.find((b) => b.kind === "transit");
  const live = pendingState(battle, clock);
  const travel = beat && transit ? (at - transit.startMs) / transit.durationMs : live.progress;

  const sound = useVisualPrefs().battleSound;
  useEffect(() => {
    const cue = sound && drawn && playing && !over && beat ? beatSound(beat.kind) : null;
    if (cue) playBeatSpec(cue);
  }, [beat?.kind, sound, drawn]);

  const build = useBuild();
  const toPlanet = () => navigate("/game");

  const collect = useCollectAll();
  const { toast } = useToast();
  const debrief = result && over ? debriefFor({ outcome: result.outcome, pillagedIron: result.spoils.iron, pillagedFuel: result.spoils.fuel, pillagedCrystal: result.spoils.crystal, influenceDamage: result.influenceDamage, log: result.log.map((message) => ({ phase: "", message })) }, battle, viewer.id) : null;
  const recordedEvents = useMemo(() => (briefing && sequence ? placeEvents(briefing.events, briefing.startTs, briefing.resolveTs, sequence.beats) : []), [briefing?.events, sequence]);
  const shown = recordedEvents.filter((e) => at >= e.playAt);
  const intel = useTargetIntel();
  const sendBuild = (parcelId: string, improvementType: "turret" | "shield_gen" | "fortress") => build.mutate({ playerId: viewer.id, parcelId, improvementType }, {
    onSuccess: () => { refreshBriefings(); },
    onError: (err) => toast({ title: "Not built", description: err.message, variant: "destructive" }),
  });
  // A finished battle stands on what the server recorded, never on the plot as it is now; terraforming and building change it.
  // "Answered" is the server's word on the finished battle: the briefing fetched while it ran does not count.
  const answered = noBriefing || (briefing?.battleId === battle.id && (briefing.result !== null || briefing.phase === "resolved"));
  const shownWhileRunning = useRef<{ biome?: string; works?: LandParcel["improvements"] } | null>(null);
  if (!resolved) shownWhileRunning.current = { biome: target?.biome, works: target?.improvements };
  // Waiting for that answer, a watched battle keeps its picture; one opened after it ended has none to show yet.
  const scene = !resolved ? shownWhileRunning.current : !answered ? shownWhileRunning.current
    : { biome: sequence?.biome ?? "unrecorded", works: result?.atLaunch?.improvements as LandParcel["improvements"] | undefined };
  const biome = scene?.biome, works = scene?.works;
  const missing = !resolved || !answered ? null : !sequence ? "Terrain and buildings" : !result?.atLaunch ? "Buildings" : null;
  const staged = !!scene;
  // The backstop counts from the moment there is a scene to draw, not from the wait for the record.
  useEffect(() => { if (!staged) return; const t = setTimeout(() => setDrawn(true), 8_000); return () => clearTimeout(t); }, [staged]);
  const stored = target ? plunder(withIntel(target, viewer.id, intel)) : null;
  const factionOf = (id: string | null | undefined, plot: LandParcel | undefined) => plot?.effectiveFaction ?? players.find((p) => p.id === id)?.playerFactionId ?? nameOf(id);
  const colors = sideColors(factionOf(battle.attackerId, source), factionOf(battle.defenderId, target));
  // Until the playback ends the stage shows the powers stored at launch; after it, the recorded ones, roll included.
  const recorded = over ? result : null;
  const committed = `${battle.troopsCommitted} troops · ${battle.resourcesBurned.iron} iron · ${battle.resourcesBurned.fuel} fuel${battle.crystalBurned ? ` · ${battle.crystalBurned} crystal` : ""}`;

  const card = "pointer-events-auto rounded-lg border border-border/70 bg-slate-950/85 p-3";
  return (
    <div ref={root} tabIndex={-1} aria-label="Battle" className="flex h-full min-h-0 flex-col bg-[#030712] text-xs outline-none motion-safe:animate-in motion-safe:fade-in motion-safe:duration-500 min-[2200px]:text-base" data-testid="battle-theatre">
      <div className="flex items-center justify-between gap-3 border-b border-border/40 px-4 py-1">
        <p className="font-display text-sm uppercase tracking-[0.2em]">Plot #{target?.plotId ?? "?"} · {side === "defender" ? (resolved ? "Your defence" : "You are under attack") : side === "attacker" ? "Your raid" : "Battle"}</p>
        <Button size="sm" variant="outline" onClick={onClose} data-testid="battle-theatre-close"><X className="mr-1 h-3 w-3" />Back to map</Button>
      </div>

      <div className="relative min-h-0 flex-1">
        <div className="absolute inset-1">
          {!staged ? <p className="absolute inset-0 flex items-center justify-center font-display uppercase tracking-[0.2em] text-slate-300 motion-safe:animate-pulse" role="status" data-testid="battle-loading">Loading the battlefield…</p> : (
          <BattleView
            onReady={() => setDrawn(true)}
            attacker={{ name: attackerName, role: side === "attacker" ? "Attacker · you" : "Attacker", color: colors.attacker, power: recorded?.attackerPower ?? battle.attackerPower }}
            defender={{ name: defenderName, role: side === "defender" ? "Defender · you" : "Defender", color: colors.defender, power: recorded?.defenderPower ?? battle.defenderPower }}
            travel={travel} beat={sequence ? beat!.kind : null} fortLevels={fortificationLevel(works as LandParcel["improvements"])} outcome={sequence?.outcome ?? null}
            biome={biome} improvements={works} troops={battle.troopsCommitted}
            beatAge={beat ? at - beat.startMs : 0} camera={sequence ? cameraDirectorAt(sequence, at) : null}
          />
          )}
        </div>

        {still && sequence && (
          <ol className={`${card} absolute left-3 top-28 max-h-[40%] w-72 list-decimal space-y-1 overflow-y-auto pl-7`} aria-label="What happened, in order" data-testid="battle-beats">
            {sequence.beats.map((b) => <li key={b.kind}>{b.caption}</li>)}
          </ol>
        )}
        {!resolved && (
          <div className="pointer-events-none absolute inset-0" data-testid="battle-live">
            <div className={`${card} absolute left-1/2 top-3 w-72 -translate-x-1/2 text-center`}>
              <p className="font-display text-3xl text-red-300" data-testid="battle-countdown">{live.awaiting ? "Awaiting the result" : formatCountdown(live.remainingMs)}</p>
              <div className="my-1 h-1.5 overflow-hidden rounded bg-muted"><div className="h-full bg-red-400" style={{ width: `${live.progress * 100}%` }} /></div>
              <p className="text-muted-foreground">Result fixed at launch, revealed when the clock runs out.</p>
            </div>
            <div className={`${card} absolute left-3 top-28 max-h-[40%] w-64 overflow-y-auto`}>
              <Row label="Committed" value={committed} />
              {briefing && <><p className="pt-2 font-display uppercase tracking-wide text-muted-foreground">As it happens</p><Timeline events={briefing.events} startTs={briefing.startTs} /></>}
            </div>
            <div className={`${card} absolute inset-x-3 bottom-3 max-h-[45%] overflow-y-auto`}>
              {briefing?.orders && target ? (
                <DefenderOrdersView
                  orders={briefing.orders} now={clock} busy={collect.isPending || build.isPending}
                  onBuild={(type) => sendBuild(target.id, type)} onCounter={onCounter}
                  onCollect={() => collect.mutate(viewer.id, {
                    onSuccess: () => { refreshBriefings(); },
                    onError: (e) => toast({ title: "Not collected", description: e.message, variant: "destructive" }),
                  })}
                />
              ) : side === "defender" ? <p className="text-muted-foreground">Fetching your orders…</p> : (
                <>
                  <Row label="Stored at the target now" value={haulText(stored) || "nothing to take"} />
                  <p className="pt-1 text-muted-foreground">A successful raid takes 30% of what is stored when it ends. The defender can still collect first.</p>
                </>
              )}
            </div>
          </div>
        )}

        {sequence && (
          <p className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 rounded border border-border/70 bg-slate-950/85 px-2 py-0.5 font-mono text-[10px] uppercase tracking-widest text-slate-300" hidden={!!debrief} data-testid="battle-recorded">Recorded battle</p>
        )}
        {!debrief && shown.length > 0 && (
          <ul className="pointer-events-none absolute bottom-10 left-3 max-w-xs space-y-1" aria-live="polite" data-testid="battle-recorded-events">
            {shown.slice(-4).map((e, i) => (
              <li key={`${e.at}:${i}`} className="rounded border-l-4 border-amber-400 bg-slate-950/85 px-2 py-1 motion-safe:animate-in motion-safe:slide-in-from-left-4">
                <span className="font-mono text-muted-foreground">Recorded at {span(e.at - briefing!.startTs)}</span> {e.text}
              </li>
            ))}
          </ul>
        )}

        {debrief && (
          <div className="pointer-events-none absolute inset-x-3 bottom-3 top-24 flex flex-col justify-end">
            <DebriefCard
              title={debrief.title} won={debrief.won}
              facts={[["Taken", haulText(debrief.spoils) || "nothing"], ...(debrief.influenceDamage === null ? [] : [["Influence damage", debrief.influenceDamage] as [string, React.ReactNode]])]}
              record={(
                <div className="grid grid-cols-2 gap-6">
                  <div>
                    <Row label={`Attack power after the ${result!.randFactor >= 0 ? "+" : ""}${result!.randFactor}% roll`} value={result!.attackerPower.toFixed(2)} />
                    <Row label="Defence power" value={result!.defenderPower.toFixed(2)} />
                    <Row label="Committed by the attacker" value={committed} />
                    {result!.outcome === "attacker_wins" && <p className="mt-1 text-muted-foreground">The plot keeps its owner. Its defence level was halved, never below 1, and the owner's plots within about 5 degrees lose 1 defence.</p>}
                    <p className="mt-1 text-muted-foreground">These rules have no casualties or experience points.</p>
                  </div>
                  <div>
                    {briefing && briefing.events.length > 0 && <div className="mb-2"><Timeline events={briefing.events} startTs={briefing.startTs} /></div>}
                    <ol className="space-y-1">{debrief.lines.map((l, i) => <li key={i} className="font-mono">{l}</li>)}</ol>
                  </div>
                </div>
              )}
            >
              {side === "defender" && (viewer.attackCooldownUntil ?? 0) > clock && <p className="text-amber-300">Your attack cooldown: {formatCountdown(viewer.attackCooldownUntil! - clock)}</p>}
              {side === "defender" && (viewer.moraleDebuffUntil ?? 0) > clock && <p className="text-amber-300">Your morale penalty: {formatCountdown(viewer.moraleDebuffUntil! - clock)}</p>}
              <NextMovesView next={briefing?.next ?? []} now={clock} busy={build.isPending} onBuild={sendBuild} onTarget={onCounter} onPlanet={toPlanet} />
            </DebriefCard>
          </div>
        )}
      </div>

      <div className="flex shrink-0 flex-wrap items-center justify-center gap-x-4 gap-y-1 border-t border-border/40 px-3 py-1.5">
        {resolved && !result && <p className={noBriefing ? "text-amber-300" : "text-muted-foreground"}>{noBriefing ? `The record of this battle is not available. ${battle.outcome === "attacker_wins" ? "The attacker won." : battle.outcome === "defender_wins" ? "The defender held." : ""}` : "Fetching the record…"}</p>}
        {missing && <p className="text-amber-200" data-testid="battle-unrecorded">{`${missing} at the time of this battle were not recorded.`}</p>}
        {!resolved && <p className="text-muted-foreground">Battle underway. The stage shows only the clock.</p>}
        {sequence && beat && <p className="font-display text-sm uppercase tracking-[0.15em]" aria-live="polite">{beat.caption}</p>}
        {sequence && (
          <div className="flex items-center gap-2" data-testid="battle-controls">
            <Button size="sm" variant="outline" aria-label={playing ? "Pause" : "Play"} disabled={over} onClick={() => setPlaying((p) => !p)}>{playing && !over ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}</Button>
            <Button size="sm" variant="outline" onClick={() => setSpeed(SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length])}>{speed}×</Button>
            <Button size="sm" variant="outline" disabled={over} onClick={() => setElapsed(length)} data-testid="battle-skip"><FastForward className="mr-1 h-3 w-3" />Skip</Button>
            <Button size="sm" variant="outline" disabled={still} onClick={() => { setElapsed(0); setPlaying(true); }}><RotateCcw className="mr-1 h-3 w-3" />Replay</Button>
            <Button size="sm" variant="outline" aria-pressed={sound} onClick={() => setVisualPref("battleSound", !sound)} data-testid="battle-sound">{sound ? <Volume2 className="mr-1 h-3 w-3" /> : <VolumeX className="mr-1 h-3 w-3" />}Sound {sound ? "on" : "off"}</Button>
          </div>
        )}
      </div>
    </div>
  );
}
