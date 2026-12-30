/**
 * A finished battle, step by step. The server sends only what this player may know; this screen holds that and a clock, sends
 * nothing back, and so can never settle, pay or change anything. It keeps three things apart: what was recorded, what the rules
 * work out from it, and the scene, which is staging.
 */
import { useEffect, useMemo, useReducer, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, ChevronFirst, ChevronLeft, ChevronRight, Pause, Play } from "lucide-react";
import { currentScene, openReplay, SPEEDS, steer, type Basis, type ReplayClock, type ReplayOrder } from "@shared/battleReplay";
import type { Showcase } from "@/architecture-lab/showcase";
import { apiRequest } from "@/lib/queryClient";
import { graphicsChoice } from "@/lib/globe/graphics";
import { usePrefersReducedMotion } from "@/hooks/usePrefersReducedMotion";
import { reading, stageAt, type View } from "@/replay-lab/staging";
import { cn } from "@/lib/utils";

const BASIS: Record<Basis, { label: string; tone: string }> = {
  launch: { label: "Recorded at launch", tone: "text-sky-200" }, settled: { label: "Recorded at the end", tone: "text-sky-200" },
  recorded: { label: "Recorded meanwhile", tone: "text-sky-200" }, rules: { label: "Worked out by the rules", tone: "text-amber-200" },
};
const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-200";
const BTN = cn("flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-lg border border-white/20 px-3 text-sm text-white hover:border-amber-200/60 disabled:opacity-40", FOCUS);
const one = (x: number) => (Math.round(x * 10) / 10).toLocaleString();
export const took = (ms: number) => { const s = Math.round(ms / 1000), m = Math.floor(s / 60); return `${m}:${String(s % 60).padStart(2, "0")}`; };
const replayKey = (viewerId: string, id: string) => ["battle-replay", viewerId, id];
const fetchReplay = async (id: string) => ((await (await apiRequest("GET", `/api/battlefront/battles/${encodeURIComponent(id)}/replay`)).json()) as { replay: View }).replay;

/** The words under the result, for somebody who has already seen it. */
export function verdict(v: View): string[] {
  const r = reading(v), won = v.outcome === "attacker_wins", out = [`${won ? v.attacker.name : v.defender.name} ${won ? "won the raid" : "held the plot"}. The attack counted ${one(r.counted)} after fortune, the defence ${one(v.defender.power)}.`];
  out.push(r.byFortune ? "Fortune decided it: with neutral fortune it would have ended the other way." : "Fortune did not decide it: with neutral fortune it would have ended the same way.");
  if (v.sent) out.push(`Sent: ${v.sent.troops} troops, ${one(v.sent.iron)} iron, ${one(v.sent.fuel)} fuel${v.sent.led ? ", led by an officer" : ""}.`);
  if (v.spoils && won) out.push(`Taken: ${one(v.spoils.iron)} iron, ${one(v.spoils.fuel)} fuel, ${one(v.spoils.crystal)} crystal.`);
  if (v.role === "spectator") out.push("What was sent, built and taken is known to the two sides only.");
  return out;
}

export default function BattleReplay({ battleId, viewerId, onBack }: { battleId: string; viewerId: string; onBack: () => void }) {
  const found = useQuery({ queryKey: replayKey(viewerId, battleId), queryFn: () => fetchReplay(battleId), staleTime: Infinity, retry: 1 });
  if (!found.data) return (
    <section className="grid h-full min-h-0 place-items-center bg-slate-950 p-6 text-center text-white" data-testid="battle-replay-wait">
      <div className="space-y-4"><p role="status">{found.isError ? "There is no step-by-step record of this battle to show. The battle and its result are not affected." : "Fetching the record…"}</p><button type="button" className={cn(BTN, "mx-auto")} onClick={onBack} data-testid="replay-back"><ArrowLeft className="h-4 w-4" aria-hidden />Back to the battle</button></div>
    </section>
  );
  return <Player key={battleId} view={found.data} viewerId={viewerId} onBack={onBack} />;
}

function Player({ view, viewerId, onBack }: { view: View; viewerId: string; onBack: () => void }) {
  const [clock, order] = useReducer((c: ReplayClock, o: ReplayOrder) => steer(c, o), view.events, openReplay), latest = useRef(clock); latest.current = clock;
  const still = usePrefersReducedMotion(), canvas = useRef<HTMLCanvasElement>(null), root = useRef<HTMLElement>(null), list = useRef<HTMLOListElement>(null), [scene, setScene] = useState<"coming" | "there" | "none">("coming");
  const now = currentScene(clock), event = view.events.find((e) => e.seq === now?.seq), staged = stageAt(view, clock);
  const told = (now?.seq ?? -1) >= (view.events.find((e) => e.kind === "outcome")?.seq ?? Infinity);

  useEffect(() => { root.current?.focus({ preventScroll: true }); }, []);
  useEffect(() => {
    if (!clock.playing) return;
    let last = performance.now(), frame = requestAnimationFrame(function step(t) { order({ do: "tick", ms: Math.min(250, t - last) }); last = t; frame = requestAnimationFrame(step); });
    return () => cancelAnimationFrame(frame);
  }, [clock.playing]);
  // The staged scene is a companion: without it, on the low graphics setting or without 3D, the record is all there.
  useEffect(() => {
    if (graphicsChoice() === "low") { setScene("none"); return; }
    let world: Showcase | null = null, gone = false;
    void (async () => {
      try {
        const [{ showcase }, { replayStage }] = await Promise.all([import("@/architecture-lab/showcase"), import("@/replay-lab/stage")]);
        if (gone || !canvas.current) return;
        world = await showcase(canvas.current, { planet: "/textures/planets/ascendancy/planet_albedo_light.webp", quality: innerWidth < 700 ? "low" : "balanced", settlements: 1, plot: view.place.plotId });
        if (gone) { world.dispose(); return; }
        const stage = replayStage(world.scene, () => stageAt(view, latest.current)); world.setStill(still); world.go("territory", 4, true); world.onFrame(() => stage.draw(latest.current.at)); setScene("there");
      } catch { if (!gone) setScene("none"); }
    })();
    return () => { gone = true; world?.dispose(); };
  }, [view, still]);
  useEffect(() => { list.current?.querySelector<HTMLElement>("[aria-current=true]")?.scrollIntoView({ block: "nearest" }); }, [now?.seq]);

  const onKey = (e: React.KeyboardEvent) => {
    if ((e.target as HTMLElement).matches("input,select,button")) { if (e.key === "Escape") onBack(); return; }
    const o: ReplayOrder | null = e.key === " " ? { do: latest.current.playing ? "pause" : "play" } : e.key === "ArrowRight" ? { do: "next" } : e.key === "ArrowLeft" ? { do: "previous" } : e.key === "Home" ? { do: "restart" } : null;
    if (o) { e.preventDefault(); order(o); } else if (e.key === "Escape") { e.stopPropagation(); onBack(); }
  };
  return (
    <section ref={root} tabIndex={-1} onKeyDown={onKey} aria-label={`Replay of the battle for plot #${view.place.plotId}`} className="relative flex h-full min-h-0 flex-col overflow-hidden bg-slate-950 text-white outline-none" data-testid="battle-replay">
      <header className="z-10 flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1 border-b border-white/10 bg-slate-950 px-3 py-2">
        <button type="button" className={BTN} onClick={onBack} data-testid="replay-back"><ArrowLeft className="h-4 w-4" aria-hidden />Back to the battle</button>
        <h2 className="min-w-0 flex-1 truncate font-display text-base font-bold sm:text-lg">{view.attacker.name} against {view.defender.name}, plot #{view.place.plotId}</h2>
        <p className="text-[13px] text-white/75" data-testid="replay-role">{view.role === "spectator" ? "You were not part of this battle" : `You were the ${view.role}`}</p>
      </header>
      <div className="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)_minmax(0,1fr)] md:grid-cols-[minmax(0,1fr)_22rem] md:grid-rows-1">
        <div className="relative min-h-0">
          <canvas ref={canvas} className="absolute inset-0 h-full w-full touch-none" aria-label="Staged scene. Drag to look around." />
          {scene !== "there" && <p className="absolute inset-0 grid place-items-center p-6 text-center text-sm text-white/80" role="status">{scene === "coming" ? "Preparing the scene…" : "The record is complete without the staged scene, which is not shown here."}</p>}
          {scene === "there" && <p className="pointer-events-none absolute left-3 top-3 max-w-[min(26rem,85%)] rounded-lg bg-black/65 px-3 py-2 text-[13px] leading-snug" data-testid="replay-staging"><span className="font-semibold">Staging, not a record.</span> {staged.caption}. The settlement is an example, not a picture of this plot.</p>}
          <p className="absolute inset-x-3 bottom-3 rounded-lg bg-black/70 px-4 py-3 text-base font-semibold leading-snug sm:text-lg" aria-live="polite" data-testid="replay-now">{event?.text}{event && <span className={cn("mt-0.5 block text-[13px] font-normal", BASIS[event.basis].tone)}>{BASIS[event.basis].label}</span>}</p>
        </div>
        <aside className="flex min-h-0 flex-col overflow-y-auto border-white/10 bg-slate-950 max-md:border-t md:border-l">
          <ol ref={list} className="p-2" aria-label="What happened, in order">
            {view.events.map((e, i) => { const at = clock.scenes[i].at, later = at > clock.at; return (
              <li key={e.seq}><button type="button" aria-current={e.seq === now?.seq} onClick={() => order({ do: "goto", seq: e.seq })} data-testid={`replay-event-${e.seq}`}
                className={cn("grid w-full grid-cols-[3rem_1fr] rounded-lg px-2 py-2 text-left text-sm hover:bg-white/5", FOCUS, e.seq === now?.seq && "bg-white/10", later && "text-white/60")}>
                <span className="tabular-nums text-white/70">{took(e.at)}</span>
                {/* Nothing about the result is on screen before the replay gets there. */}
                <span>{later && (e.kind === "outcome" || e.kind === "spoils" || e.kind === "influence" || e.kind === "chance") ? "Not reached yet" : e.text}{e.power !== undefined && !later && <span className="text-white/75"> {e.power >= 0 ? "+" : ""}{one(e.power)}</span>}</span>
              </button></li>
            ); })}
          </ol>
          <div className="border-t border-white/10 p-4 text-sm leading-relaxed" data-testid="replay-verdict">
            {told ? <><ul className="space-y-1.5">{verdict(view).map((l) => <li key={l}>{l}</li>)}</ul><Compare view={view} viewerId={viewerId} /></> : <p className="text-white/70">The result appears here when the replay reaches it.</p>}
            <p className="mt-3 text-[13px] text-white/70">Losses, single shots and positions are not available: the game settles a battle in one step and never works them out.</p>
          </div>
        </aside>
      </div>
      <footer className="z-10 flex shrink-0 flex-wrap items-center gap-2 border-t border-white/10 bg-slate-950 px-3 py-2 pb-[calc(0.5rem+env(safe-area-inset-bottom,0px))]" data-testid="replay-controls">
        <button type="button" className={BTN} aria-label="Back to the start" onClick={() => order({ do: "restart" })}><ChevronFirst className="h-5 w-5" aria-hidden /></button>
        <button type="button" className={BTN} aria-label="Step back" onClick={() => order({ do: "previous" })} data-testid="replay-previous"><ChevronLeft className="h-5 w-5" aria-hidden /></button>
        <button type="button" className={cn(BTN, "min-w-28 bg-amber-100 font-bold text-slate-950 hover:bg-white")} onClick={() => order({ do: clock.playing ? "pause" : "play" })} data-testid="replay-play">{clock.playing ? <Pause className="h-4 w-4" aria-hidden /> : <Play className="h-4 w-4" aria-hidden />}{clock.playing ? "Pause" : clock.at >= clock.end ? "Again" : "Play"}</button>
        <button type="button" className={BTN} aria-label="Step forward" onClick={() => order({ do: "next" })} data-testid="replay-next"><ChevronRight className="h-5 w-5" aria-hidden /></button>
        <input type="range" min={0} max={1000} value={Math.round((clock.at / clock.end) * 1000)} onChange={(e) => order({ do: "seek", at: (Number(e.target.value) / 1000) * clock.end })} aria-label="Place in the replay" aria-valuetext={event?.text} className="h-11 min-w-40 flex-1 accent-amber-200" data-testid="replay-seek" />
        <div role="group" aria-label="Speed" className="flex gap-1">{SPEEDS.map((s) => <button key={s} type="button" aria-pressed={clock.speed === s} onClick={() => order({ do: "speed", speed: s })} className={cn("min-h-11 min-w-10 rounded-lg px-2 text-sm tabular-nums text-white/80 hover:bg-white/10", FOCUS, clock.speed === s && "bg-white/15 font-bold text-white")}>{s}×</button>)}</div>
      </footer>
    </section>
  );
}

/** Beside another finished battle of the player's own. */
function Compare({ view, viewerId }: { view: View; viewerId: string }) {
  const [other, setOther] = useState("");
  const mine = useQuery<{ battles: { battleId: string; side: string; status: string; startTs: number }[] }>({ queryKey: ["battle-replay-list", viewerId], queryFn: async () => (await apiRequest("GET", "/api/battlefront")).json(), staleTime: 30_000 });
  const choices = useMemo(() => (mine.data?.battles ?? []).filter((b) => b.status === "resolved" && b.battleId !== view.battleId).slice(0, 12), [mine.data, view.battleId]);
  const second = useQuery({ queryKey: replayKey(viewerId, other), queryFn: () => fetchReplay(other), enabled: !!other, staleTime: Infinity, retry: 1 });
  if (!choices.length) return null;
  const rows: [string, (v: View) => string][] = [["Attack", (v) => one(v.attacker.power)], ["Fortune", (v) => `${v.chance > 0 ? "+" : ""}${one(v.chance)}%`], ["Attack counted", (v) => one(reading(v).counted)], ["Defence", (v) => one(v.defender.power)], ["Result", (v) => (v.outcome === "attacker_wins" ? "Attacker won" : "Defender held")]];
  return (
    <div className="mt-4">
      <label className="block text-[13px] text-white/75">Compare with
        <select value={other} onChange={(e) => setOther(e.target.value)} className={cn("mt-1 block min-h-11 w-full rounded-lg border border-white/20 bg-slate-900 px-2 text-sm text-white", FOCUS)} data-testid="replay-compare"><option value="">another battle of yours</option>{choices.map((b) => <option key={b.battleId} value={b.battleId}>{b.side === "attacker" ? "Your attack" : "Your defence"}, {new Date(b.startTs).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}</option>)}</select>
      </label>
      {second.isError && <p className="mt-2 text-amber-200">That battle has no record to compare.</p>}
      {second.data && <table className="mt-2 w-full text-left text-[13px]" data-testid="replay-table"><thead><tr><th /><th scope="col" className="py-1 pr-2">This battle</th><th scope="col">The other, plot #{second.data.place.plotId}</th></tr></thead><tbody>{rows.map(([name, f]) => <tr key={name} className="border-t border-white/10"><th scope="row" className="py-1 pr-2 font-normal text-white/75">{name}</th><td className="pr-2 tabular-nums">{f(view)}</td><td className="tabular-nums">{f(second.data!)}</td></tr>)}</tbody></table>}
    </div>
  );
}
