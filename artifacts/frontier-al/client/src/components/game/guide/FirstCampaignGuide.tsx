/**
 * The first-game guide: one objective at a time, beside the map. It reads the same server data as the game, so an
 * objective is done when it is really done, however the player got there. It opens windows and points at controls;
 * it never claims, builds, spends or attacks for the player.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ArrowDownToLine, Check, ChevronDown, ChevronLeft, Clock, Crown, Factory, Flag, Globe2, Landmark, MapPin, Package, Pickaxe, Shield, Store, X,
  type LucideIcon,
} from "lucide-react";
import type { Archetype } from "@shared/commanderGenesisCatalog";
import {
  GUIDE_MARKS, GUIDE_STEPS, doneCount, isEstablished, meanwhile, nextStep, resourceGuide, stepDone, stepState,
  type GoalAction, type GuideFacts, type GuideMark, type GuideStep,
} from "@shared/onboarding";
import { onceFor } from "@/audio/director";
import { commanderVoice } from "@/audio/voice";
import { linesForGuide } from "@/audio/voiceCues";
import { errorText, useTerritory } from "@/hooks/useTerritory";
import { usePrefersReducedMotion } from "@/hooks/usePrefersReducedMotion";
import { useToast } from "@/hooks/use-toast";
import { GUIDE_TARGETS, OPEN_GUIDE_EVENT, useGuideChange, useGuideProgress, type OpenGuideDetail } from "@/lib/guide";
import { territoryUi, useTerritoryUi } from "@/lib/territoryUi";
import { cn } from "@/lib/utils";
import { CommanderPortrait } from "../commander/CommanderIdentityMark";
import { CampaignTracker } from "./CampaignTracker";
import { GuideComplete } from "./GuideComplete";
import { GuideSpotlight, revealTarget } from "./GuideSpotlight";
import { stepCopy } from "./guideCopy";

export type GuidePlace = "map" | "commander" | "armory" | "university" | "battle" | "market" | "faction" | "name-commander";

export interface FirstCampaignGuideProps {
  playerId: string;
  commander: { name: string; archetype: Archetype | null } | null;
  /** False until the Commander has been loaded; the guide waits rather than guess. */
  commanderKnown: boolean;
  battles: number;
  lessons?: number;
  officers?: number;
  /** A plot is selected on the map. */
  plotSelected: boolean;
  /** The arrival screens or a dialog are up. The guide keeps out of the way. */
  busy: boolean;
  onGo: (place: GuidePlace) => void;
  /** The objective on screen, or null when the guide is away, so the game can clear unrelated panels. */
  onStep?: (step: GuideStep | null) => void;
  /** Where the card may sit: the space between the side panels. */
  insetClassName?: string;
  /** A place (Headquarters, War Room…) is open; `dock` is the strip in it kept for the guide. */
  placeOpen?: boolean;
  dock?: HTMLElement | null;
}

const isMark = (s: GuideStep): s is GuideMark => (GUIDE_MARKS as readonly string[]).includes(s);
const BUTTON = "min-h-9 rounded-lg px-3 text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-200 disabled:opacity-50";
const MAIN = cn(BUTTON, "bg-amber-200 text-slate-950 hover:bg-amber-100");
const PLAIN = cn(BUTTON, "border border-white/20 text-white/85 hover:bg-white/10");

const ICON: Record<GuideStep, LucideIcon> = {
  explore: Globe2, claim: MapPin, base: Factory, resources: Package, headquarters: Landmark, mine: Pickaxe, collect: ArrowDownToLine,
  commander: Crown, battle: Shield, market: Store, next: Flag,
};
/** Objectives finished by acting in the game. The card gets out of the way while the player does. */
const HANDS_ON: readonly GuideStep[] = ["claim", "headquarters", "mine", "collect"];

const GOAL_PLACE: Record<Exclude<GoalAction, "base">, GuidePlace> = {
  map: "map", commander: "commander", battle: "battle", market: "market", lessons: "university", faction: "faction",
};

export function FirstCampaignGuide(props: FirstCampaignGuideProps) {
  // A new key per player: where someone was browsing never carries over to another account.
  return <Guide key={props.playerId} {...props} />;
}

function Guide({ playerId, commander, commanderKnown, battles, lessons = 0, officers = 0, plotSelected, busy, onGo, onStep, insetClassName, dock = null, placeOpen = false }: FirstCampaignGuideProps) {
  const progress = useGuideProgress(playerId);
  const change = useGuideChange(playerId);
  const overview = useTerritory(playerId).data;
  const windows = useTerritoryUi();
  const reduced = usePrefersReducedMotion();
  const { toast } = useToast();
  const [cursor, setCursor] = useState<GuideStep | null>(null);
  const [putOff, setPutOff] = useState<GuideStep[]>([]);
  const [collapsed, setCollapsed] = useState(false);
  /** Reading it again from the start: walk through every step, including finished ones. */
  const [review, setReview] = useState(false);
  const started = useRef(false);
  /** The player pressed the objective's own button and is doing it now. */
  const [acting, setActing] = useState<GuideStep | null>(null);
  const [flash, setFlash] = useState<GuideStep | null>(null);

  const facts: GuideFacts | null = useMemo(
    () => (overview && progress.data && commanderKnown
      ? { overview, marks: progress.data.marks, commanderNamed: !!commander, doctrine: commander?.archetype ?? null, battles, lessons, officers }
      : null),
    [overview, progress.data, commanderKnown, commander, battles, lessons, officers],
  );
  const status = progress.data?.status;

  // A new player meets the guide once the arrival screens are gone. Someone who already plays is never put into it.
  useEffect(() => {
    if (started.current || busy || !facts || status !== "none") return;
    started.current = true;
    if (!isEstablished(facts)) change.mutate({ status: "active" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busy, facts, status]);

  // Reopened from Help.
  useEffect(() => {
    const open = (event: Event) => {
      const fromStart = (event as CustomEvent<OpenGuideDetail>).detail?.fromStart === true;
      if (!progress.data) {
        toast({ title: "The guide could not be opened", description: progress.error ? errorText(progress.error) : "It is still loading. Try again in a moment.", variant: "destructive" });
        void progress.refetch();
        return;
      }
      started.current = true;
      setCollapsed(false);
      setPutOff([]);
      const again = fromStart || progress.data.status === "finished";
      setReview(again);
      setCursor(again ? GUIDE_STEPS[0] : null);
      change.mutate(again ? { restart: true } : { status: "active" });
    };
    window.addEventListener(OPEN_GUIDE_EVENT, open);
    return () => window.removeEventListener(OPEN_GUIDE_EVENT, open);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [progress.data, progress.error]);

  const current = facts ? nextStep(facts, putOff) : null;
  const step = cursor ?? current;

  // Picking a plot is looking around: no need to press anything.
  useEffect(() => {
    if (status === "active" && !review && plotSelected && current === "explore") change.mutate({ mark: "explore" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, review, plotSelected, current]);

  // Said once, at the moment the game itself reports an objective done.
  const doneNow = facts && status === "active" ? GUIDE_STEPS.filter((s) => HANDS_ON.includes(s) && stepDone(s, facts)).join() : null;
  const doneBefore = useRef<string | null>(null);
  useEffect(() => {
    const before = doneBefore.current;
    doneBefore.current = doneNow;
    if (before === null || doneNow === null) return;
    const fresh = doneNow.split(",").filter((s) => s && !before.split(",").includes(s)) as GuideStep[];
    if (fresh.length) setFlash(fresh[fresh.length - 1]);
  }, [doneNow]);
  useEffect(() => {
    if (!flash) return;
    const timer = setTimeout(() => setFlash(null), 4000);
    return () => clearTimeout(timer);
  }, [flash]);

  // Building straight from the base window is doing it too: get out of the way once work starts.
  const phase = facts && step ? `${step}:${stepState(step, facts).kind}` : "";
  const phaseBefore = useRef("");
  useEffect(() => {
    if (step && phaseBefore.current === `${step}:ready` && phase === `${step}:waiting`) setActing(step);
    phaseBefore.current = phase;
  }, [phase, step]);

  const shownStep = facts && status === "active" ? step : null;
  const spokenStep = shownStep && !busy ? shownStep : null;
  useEffect(() => { if (spokenStep && onceFor(`guide:${playerId}:${spokenStep}`)) commanderVoice.passage(linesForGuide(spokenStep)); }, [spokenStep]); // eslint-disable-line react-hooks/exhaustive-deps
  // Another account: its guide does not go on in the last one's words.
  useEffect(() => () => commanderVoice.stop(), []);
  useEffect(() => { onStep?.(shownStep); }, [shownStep]); // eslint-disable-line react-hooks/exhaustive-deps

  if (facts && status !== "active" && !busy && typeof document !== "undefined") {
    return (
      <CampaignTracker
        playerId={playerId} facts={facts} offered={status === "finished"} insetClassName={insetClassName} hidden={placeOpen}
        onPick={(action) => { if (action === "base") territoryUi.openBase(facts.overview.territories[0]?.parcelId ?? null); else onGo(GOAL_PLACE[action]); }}
      />
    );
  }
  if (!facts || status !== "active" || !step || busy || typeof document === "undefined") return null;

  const at = GUIDE_STEPS.indexOf(step);
  const state = stepState(step, facts);
  const copy = stepCopy(step, facts, commander?.name ?? null);
  const targets = GUIDE_TARGETS[step] ?? [];
  const covered = !!(windows.base || windows.terminal);

  const forward = () => {
    if (isMark(step) && !stepDone(step, facts)) change.mutate({ mark: step });
    const following = GUIDE_STEPS[at + 1];
    if (!following) return finish();
    // Reading back through earlier steps, or the whole guide again: one step at a time. Otherwise back to the current one.
    const walking = review || (current !== null && at + 1 < GUIDE_STEPS.indexOf(current));
    setCursor(walking ? following : null);
  };
  const finish = () => {
    setReview(false);
    setCursor(null);
    change.mutate({ status: "finished" });
  };
  const skip = () => {
    setReview(false);
    setCursor(null);
    change.mutate({ status: "paused" });
    toast({ title: "Guide put away", description: "Your place is kept. Open Help to continue." });
  };
  const openBase = () => {
    territoryUi.openBase(facts.overview.territories[0]?.parcelId ?? null);
    if (targets.length) revealTarget(targets, !reduced);
    if (HANDS_ON.includes(step)) setActing(step);
  };
  const Icon = ICON[step];
  const portrait = (
    <CommanderPortrait commander={{ id: "advisor", name: commander?.name ?? "Your", tier: "sentinel" }} archetype={commander?.archetype ?? null} />
  );
  const praise = flash && (
    <p role="status" className="guide-pop flex items-center gap-2 rounded-lg border border-emerald-300/50 bg-emerald-400/15 px-3 py-2 text-[13px] font-semibold text-emerald-100" data-testid="guide-flash">
      <span className="guide-tick grid h-5 w-5 shrink-0 place-items-center rounded-full bg-emerald-300 text-slate-950"><Check className="h-3.5 w-3.5" aria-hidden /></span>
      {stepCopy(flash, facts, commander?.name ?? null).done}
    </p>
  );

  if (step === "next") {
    return createPortal(
      <GuideComplete
        facts={facts} commander={commander?.name ?? null} portrait={portrait}
        onBack={() => setCursor(GUIDE_STEPS[at - 1])}
        onContinue={forward}
        onPick={(action) => { finish(); if (action === "base") openBase(); else onGo(GOAL_PLACE[action]); }}
      />,
      document.body,
    );
  }

  // Inside a place the guide sits in the window's own strip, so it never lies over what it is explaining.
  if (placeOpen) {
    if (!dock) return null;
    const inPlace = targets.filter((t) => !t.startsWith("rail-group-"));
    return createPortal(
      <section aria-label="First campaign guide" data-testid={collapsed ? "guide-pill" : "guide-card"} data-step={step} className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-amber-300/50 bg-slate-950/90 px-4 py-2.5 text-white lg:px-6">
        <span className="h-12 w-12 shrink-0 overflow-hidden rounded-full border-2 border-amber-200/50 bg-slate-900" data-testid="guide-advisor">{portrait}</span>
        <div className="min-w-0 flex-1 basis-60">
          <h2 className="text-[15px] font-bold leading-snug" aria-live="polite" data-testid="guide-title">{copy.title} <span className="ml-1 whitespace-nowrap text-xs font-normal text-white/65" data-testid="guide-count">{at + 1} of {GUIDE_STEPS.length}</span></h2>
          {!collapsed && <p className="mt-0.5 text-[13px] leading-snug text-white/85">{(copy.inPlace ?? copy.lines).join(" ")}</p>}
          {state.kind === "blocked" && <p role="status" className="mt-0.5 text-[13px] text-amber-200" data-testid="guide-blocked">{state.reason}</p>}
          {change.isError && <p role="alert" className="mt-0.5 text-xs text-rose-200" data-testid="guide-unsaved">Your place in the guide could not be saved. The game itself is not affected.</p>}
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-2">
          {at > 0 && <button type="button" onClick={() => setCursor(GUIDE_STEPS[at - 1])} className={cn(PLAIN, "px-2")} aria-label="Previous step" data-testid="guide-back"><ChevronLeft className="h-4 w-4" /></button>}
          {step === "commander" && !facts.commanderNamed && state.kind === "ready" && <button type="button" onClick={() => onGo("name-commander")} className={PLAIN} data-testid="guide-action">Name them</button>}
          {isMark(step) ? <button type="button" onClick={forward} className={MAIN} data-testid="guide-next">Next</button>
            : <button type="button" onClick={() => onGo("map")} className={MAIN} data-testid="guide-action">Back to the planet</button>}
          <button type="button" onClick={() => setCollapsed(!collapsed)} aria-expanded={!collapsed} aria-label={collapsed ? "Show the guide's text" : "Make the guide smaller"} data-testid="guide-collapse" className="rounded-md p-1.5 text-white/65 max-md:grid max-md:min-w-11 max-md:place-items-center hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-200"><ChevronDown className={cn("h-4 w-4", collapsed && "rotate-180")} /></button>
          <button type="button" onClick={skip} aria-label="Skip the guide" title="Skip the guide" data-testid="guide-skip" className="rounded-md p-1.5 text-white/65 max-md:grid max-md:min-w-11 max-md:place-items-center hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-200"><X className="h-4 w-4" /></button>
        </div>
        <GuideSpotlight targets={state.kind === "done" ? [] : inPlace} />
      </section>,
      dock,
    );
  }

  // Small on request, or while the player is busy doing what it asked. A problem brings it back.
  if (collapsed || (acting === step && state.kind !== "blocked" && state.kind !== "done")) {
    return createPortal(
      <>
        <div className={cn("pointer-events-none fixed inset-x-3 bottom-36 z-[60] flex flex-col items-start gap-2 md:bottom-auto md:top-[4.75rem] md:items-center", insetClassName)}>
          {praise}
          <button
            type="button"
            onClick={() => { setCollapsed(false); setActing(null); }}
            data-testid="guide-pill"
            data-step={step}
            className={cn(BUTTON, "pointer-events-auto flex min-h-11 max-w-[85vw] items-center gap-2.5 rounded-full border border-amber-300/60 bg-slate-950/95 py-1 pl-1.5 pr-4 text-left text-amber-100 shadow-lg md:max-w-md")}
            aria-label={`Open the guide: ${copy.title}`}
          >
            <span className="h-8 w-8 shrink-0 overflow-hidden rounded-full border border-amber-200/50 bg-slate-900">{portrait}</span>
            <Icon className="h-4 w-4 shrink-0" aria-hidden />
            <span className="truncate text-[13px]">{copy.title}</span>
            {state.kind === "waiting" && <span className="shrink-0 font-mono text-cyan-200"><Countdown until={state.until} serverNow={facts.overview.serverNow} /></span>}
          </button>
        </div>
        <GuideSpotlight targets={targets} />
      </>,
      document.body,
    );
  }

  return createPortal(
    <>
      <div className={cn("pointer-events-none fixed inset-x-2 z-[60] flex justify-center md:bottom-auto md:top-[4.75rem]", covered ? "bottom-[4.5rem]" : "top-[calc(var(--top-h)+0.25rem)]", insetClassName)}>
        <section
          aria-label="First campaign guide"
          data-testid="guide-card"
          data-step={step}
          className="pointer-events-auto flex max-h-[min(23.25rem,calc(100dvh-11rem))] w-full max-w-[23rem] flex-col rounded-2xl border border-amber-300/50 bg-slate-950/95 text-white shadow-2xl backdrop-blur-md"
        >
          <header className="flex items-center gap-2 px-4 pt-3">
            <span className="h-11 w-11 shrink-0 overflow-hidden rounded-full border-2 border-amber-200/50 bg-slate-900" data-testid="guide-advisor">{portrait}</span>
            <div className="min-w-0 flex-1">
              <p className="break-words text-[13px] font-semibold leading-tight text-amber-100">{commander ? `Commander ${commander.name}` : "Frontier Command"}</p>
              <p className="flex gap-1.5 font-mono text-[11px] uppercase tracking-wide text-white/65"><span className="truncate">{copy.chapter}</span><span className="shrink-0" data-testid="guide-count">{at + 1}/{GUIDE_STEPS.length}</span></p>
            </div>
            <button type="button" onClick={() => setCollapsed(true)} aria-label="Make the guide smaller" title="Make smaller" data-testid="guide-collapse" className="rounded-md p-1.5 text-white/65 max-md:grid max-md:min-w-11 max-md:place-items-center hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-200"><ChevronDown className="h-4 w-4" /></button>
            <button type="button" onClick={skip} aria-label="Skip the guide" title="Skip the guide" data-testid="guide-skip" className="rounded-md p-1.5 text-white/65 max-md:grid max-md:min-w-11 max-md:place-items-center hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-200"><X className="h-4 w-4" /></button>
          </header>
          <div
            className="mx-4 mt-2 h-1 overflow-hidden rounded-full bg-white/15"
            role="progressbar" aria-label="Objectives done" aria-valuemin={0} aria-valuemax={GUIDE_STEPS.length} aria-valuenow={doneCount(facts)}
          >
            <div className="h-full bg-amber-300 motion-safe:transition-[width] motion-safe:duration-500" style={{ width: `${(doneCount(facts) / GUIDE_STEPS.length) * 100}%` }} />
          </div>

          <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-4 py-3 text-[13px] leading-relaxed text-white/85">
            {praise}
            <h2 className="flex items-center gap-2.5 text-base font-bold leading-snug text-white" aria-live="polite" data-testid="guide-title">
              <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-amber-300/15 text-amber-200"><Icon className="h-[1.1rem] w-[1.1rem]" aria-hidden /></span>
              {copy.title}
            </h2>
            {state.kind === "done" ? (
              <p className="flex items-start gap-2 text-emerald-200" data-testid="guide-done"><Check className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />{copy.done}</p>
            ) : null}
            {copy.lines.map((line) => <p key={line}>{line}</p>)}
            {step === "resources" && <Resources facts={facts} />}
            {step === "commander" && facts.commanderNamed && (
              <div className="flex gap-2">
                <button type="button" onClick={() => onGo("university")} className={PLAIN} data-testid="guide-academy">Academy</button>
                <button type="button" onClick={() => onGo("armory")} className={PLAIN} data-testid="guide-armory">Armory</button>
              </div>
            )}
            {state.kind === "waiting" && <Waiting reason={state.reason} until={state.until} serverNow={facts.overview.serverNow} />}
            {state.kind === "blocked" && <p role="status" className="rounded-lg border border-amber-300/40 bg-amber-300/10 px-3 py-2 text-amber-100" data-testid="guide-blocked">{state.reason}</p>}
            {copy.more && (
              <details key={step} className="group text-white/75" data-testid="guide-more">
                <summary className="flex cursor-pointer list-none items-center gap-1 rounded text-xs font-semibold text-amber-200/90 hover:text-amber-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-200">
                  <ChevronDown className="h-3.5 w-3.5 -rotate-90 group-open:rotate-0" aria-hidden />More about this
                </summary>
                {copy.more.map((line) => <p key={line} className="mt-1.5">{line}</p>)}
              </details>
            )}
            {change.isError && <p role="alert" className="text-xs text-rose-200" data-testid="guide-unsaved">Your place in the guide could not be saved. The game itself is not affected.</p>}
          </div>

          <footer className="flex flex-wrap items-center gap-2 border-t border-white/10 px-4 py-3">
            {at > 0 && (
              <button type="button" onClick={() => setCursor(GUIDE_STEPS[at - 1])} className={cn(PLAIN, "mr-auto px-2")} aria-label="Previous step" data-testid="guide-back"><ChevronLeft className="h-4 w-4" /></button>
            )}
            <StepActions
              step={step}
              state={state.kind}
              facts={facts}
              openBase={openBase}
              onGo={onGo}
              onNext={forward}
              onMeanwhile={meanwhile(step, facts) ? () => setCursor(meanwhile(step, facts)) : undefined}
              onLater={() => { setPutOff((l) => [...l, step]); setCursor(null); }}
            />
          </footer>
        </section>
      </div>
      <GuideSpotlight targets={state.kind === "done" ? [] : targets} />
    </>,
    document.body,
  );
}

function StepActions({ step, state, facts, openBase, onGo, onNext, onMeanwhile, onLater }: {
  step: GuideStep;
  state: "ready" | "done" | "waiting" | "blocked";
  facts: GuideFacts;
  openBase: () => void;
  onGo: (place: GuidePlace) => void;
  onNext: () => void;
  onMeanwhile?: () => void;
  onLater: () => void;
}) {
  const next = (label = "Next", main = true) => <button type="button" onClick={onNext} className={main ? MAIN : PLAIN} data-testid="guide-next">{label}</button>;
  const go = (label: string, onClick: () => void, main = true) => <button type="button" onClick={onClick} className={main ? MAIN : PLAIN} data-testid="guide-action">{label}</button>;
  if (state === "done") return next();
  if (state === "waiting") {
    return <>{onMeanwhile && <button type="button" onClick={onMeanwhile} className={PLAIN} data-testid="guide-meanwhile">Carry on meanwhile</button>}{go("Show me", openBase)}</>;
  }
  if (state === "blocked") {
    return <><button type="button" onClick={onLater} className={PLAIN} data-testid="guide-later">Leave for later</button>{step === "claim" ? go("Look for land", () => onGo("map")) : go("Open base", openBase)}</>;
  }
  switch (step) {
    case "explore": return next("I have looked around");
    case "claim": return go("Choose my territory", openBase);
    case "base": return <>{go("Open my base", openBase, false)}{next()}</>;
    case "resources": return <>{go("See my stores", openBase, false)}{next()}</>;
    case "headquarters":
    case "mine": return go("Take me there", openBase);
    case "collect": return go("Go and collect", openBase);
    case "commander":
      return facts.commanderNamed
        ? <>{go("Commander", () => onGo("commander"), false)}{next()}</>
        : <>{next("Not now", false)}{go("Name them", () => onGo("name-commander"))}</>;
    case "battle": return <>{go("Open War Room", () => onGo("battle"), false)}{next()}</>;
    case "market": return <>{go("Open Market", () => onGo("market"), false)}{next()}</>;
  }
}

function Resources({ facts }: { facts: GuideFacts }) {
  return (
    <table className="w-full text-left text-xs" data-testid="guide-resources">
      <thead className="text-white/60"><tr><th className="pb-1 font-medium">You have</th><th className="pb-1 font-medium">Comes from</th><th className="pb-1 font-medium">Pays for</th></tr></thead>
      <tbody>
        {resourceGuide().map((r) => (
          <tr key={r.resource} className="border-t border-white/10 align-top leading-tight">
            <td className="py-[3px] pr-2 font-semibold capitalize text-white">{r.resource} <span className="font-mono font-normal text-amber-100">{Math.floor(facts.overview.inventory[r.resource]).toLocaleString()}</span></td>
            <td className="py-[3px] pr-2">{r.from}</td>
            <td className="py-[3px]">{r.use}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Countdown({ until, serverNow }: { until: number | null; serverNow: number }) {
  // Counted from the server's clock at the last answer; this device's clock only measures the time since.
  const [since] = useState(() => ({ at: Date.now() }));
  const [, tick] = useState(0);
  const last = useRef(serverNow);
  if (last.current !== serverNow) { last.current = serverNow; since.at = Date.now(); }
  useEffect(() => { const id = setInterval(() => tick((n) => n + 1), 1000); return () => clearInterval(id); }, []);
  const left = until === null ? 0 : Math.max(0, Math.ceil((until - serverNow - (Date.now() - since.at)) / 1000));
  return <>{left > 0 ? `${left}\u00a0s` : "any moment"}</>;
}

function Waiting({ reason, until, serverNow }: { reason: string; until: number | null; serverNow: number }) {
  return (
    <p className="flex items-start gap-2 rounded-lg border border-cyan-300/30 bg-cyan-300/10 px-3 py-2 text-cyan-50" data-testid="guide-waiting">
      <Clock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      <span>{reason} Ready: <span className="font-mono"><Countdown until={until} serverNow={serverNow} /></span>.</span>
    </p>
  );
}
