import { useEffect, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Check, Crown, LockKeyhole } from "lucide-react";
import { ARCHETYPES, type Archetype } from "@shared/commanderGenesisCatalog";
import { DOCTRINES, DOCTRINE_EFFECT, DOCTRINE_PERMANENT, doctrineLeanings } from "@shared/doctrines";
import { COMMANDER_NAME_MAX, validateCommanderName, type PersonalCommander } from "@shared/personalCommander";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { describeNamingError, personalCommanderQueryKey, useNamePersonalCommander } from "@/lib/personalCommander";
import { apiRequest } from "@/lib/queryClient";
import { cn } from "@/lib/utils";
import { hear } from "@/audio/director";
import { commanderVoice } from "@/audio/voice";
import { factionColour, FactionMark } from "../FactionMark";
import { DoctrineEmblem } from "./DoctrineEmblem";
import { CommanderPortrait, commanderGenesisQueryKey } from "./CommanderIdentityMark";

/** Starting points only; the player types their own. All pass the same validation as a typed name. */
export const SUGGESTED_NAMES = ["Vesper", "Halcyon", "Ostrava", "Marrow", "Isolde", "Corvin"] as const;

export interface PersonalCommanderCeremonyProps {
  /** The signed-in player; scopes the cached Commander once named. */
  playerId: string;
  open: boolean;
  /** "new": first visit of a new player. "returning": an existing player is meeting their Commander. */
  mode: "new" | "returning";
  /** What the player already has, so that the first words are about their own civilization. */
  facts?: { faction: string | null; plots: number };
  /** Player pressed Later, Escape or Continue. The parent decides whether to ask again. */
  onClose: (named: PersonalCommander | null) => void;
}

/** The transmission that opens the ceremony. Short, skippable, and static under reduced motion. */
export const TRANSMISSION = {
  new: [
    "Incoming transmission from Frontier Command.",
    "A new civilization has landed. Every civilization needs a Commander.",
    "One is standing by for you: free, loyal to your account, and built to remember.",
  ],
  returning: [
    "Incoming transmission from Frontier Command.",
    "Your civilization has grown without a Commander of its own.",
    "One has been assigned to you. They will remember every campaign from here on.",
  ],
} as const;

const COPY = {
  new: {
    title: "Name your Commander",
    lead: "Every civilization on Frontier is led by a Commander. Yours is free, belongs to your account, and remembers what your civilization does.",
  },
  returning: {
    title: "Meet your Commander",
    lead: "Your civilization now has a personal Commander: free, tied to your account, and built to remember your campaigns. Give them a name and they take command.",
  },
} as const;

type Stage = "transmission" | "naming" | "doctrine" | "confirm" | "done";

interface GenesisResult { profile: { archetype: Archetype } | null }

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-200";
const PRIMARY = `min-h-11 rounded-lg bg-amber-100 px-5 text-sm font-bold text-slate-950 hover:bg-white disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS}`;
const SECONDARY = `min-h-11 rounded-lg border border-white/20 px-4 text-sm text-white/80 hover:bg-white/5 disabled:opacity-50 ${FOCUS}`;

/**
 * Meeting the Commander: transmission, name, doctrine, confirmation. Nothing is saved before the player confirms,
 * so every Back is free. Confirming saves the name, then the doctrine; if only the second fails, the player is told
 * exactly that and Confirm retries only what is missing. Both endpoints return what already exists on a repeat.
 */
export function PersonalCommanderCeremony({ playerId, open, mode, facts, onClose }: PersonalCommanderCeremonyProps) {
  // A new key per player: a draft can never follow someone into another account.
  return <Ceremony key={playerId} playerId={playerId} open={open} mode={mode} facts={facts} onClose={onClose} />;
}

function Ceremony({ playerId, open, mode, facts, onClose }: PersonalCommanderCeremonyProps) {
  const queryClient = useQueryClient();
  const name = useNamePersonalCommander(playerId);
  const doctrine = useMutation({
    meta: { sound: "oath" },
    mutationFn: async (input: { commanderId: string; archetype: Archetype }) =>
      (await (await apiRequest("POST", `/api/commanders/${input.commanderId}/genesis`, { archetype: input.archetype })).json()) as GenesisResult,
    onSuccess: (result, input) => {
      queryClient.setQueryData(commanderGenesisQueryKey(input.commanderId), { status: "seeded", ...result });
      void queryClient.invalidateQueries({ queryKey: personalCommanderQueryKey(playerId) });
    },
  });
  const [value, setValue] = useState("");
  const [chosen, setChosen] = useState<Archetype | null>(null);
  const [named, setNamed] = useState<PersonalCommander | null>(null);
  const [sealed, setSealed] = useState<Archetype | null>(null);
  const [stage, setStage] = useState<Stage>("transmission");
  // State updates arrive a render late; this stops a second press in the same moment.
  const saving = useRef(false);
  const checked = validateCommanderName(value);
  const busy = name.isPending || doctrine.isPending;

  useEffect(() => {
    // The typed name and the picked doctrine stay as a draft until they are confirmed.
    if (open) { setStage("transmission"); setNamed(null); setSealed(null); name.reset(); doctrine.reset(); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Each doctrine has its own arrangement of the theme, in one key and tempo, so looking from one to the next is no break.
  useEffect(() => {
    hear({ ceremony: !open ? null : stage === "doctrine" || stage === "confirm" || stage === "done" ? "doctrine" : "meeting", doctrine: chosen ?? sealed });
  }, [open, stage, chosen, sealed]);
  useEffect(() => () => hear({ ceremony: null, doctrine: null }), []);
  // Each step has its own words. Going on ends them, so nobody waits for a voice.
  useEffect(() => {
    if (!open) return;
    commanderVoice.passage(stage === "transmission" ? ["commander.call.001", ...(mode === "new" ? ["commander.need.001", "commander.standby.001"] : ["commander.returning.001"])]
      : stage === "naming" ? ["commander.name.001"] : stage === "doctrine" ? [chosen ? `doctrine.${chosen}.intro.001` : "commander.doctrine.001"] : stage === "confirm" ? (chosen ? [`doctrine.${chosen}.select.001`] : [])
      : [sealed ? `doctrine.${sealed}.confirm.001` : "commander.created.001", "commander.first-order.001"]);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `sealed` arrives together with the last step
  }, [open, stage, stage === "doctrine" ? chosen : null]);
  useEffect(() => { if (open) return () => commanderVoice.stop(); }, [open]);

  const confirm = async () => {
    if (saving.current || !checked.ok) return;
    saving.current = true;
    try {
      const commander = named ?? (await name.mutateAsync(checked.name)).commander;
      if (!commander) return;
      setNamed(commander);
      if (chosen) {
        const result = await doctrine.mutateAsync({ commanderId: commander.id, archetype: chosen });
        setSealed(result.profile?.archetype ?? null);
      } else {
        setSealed(commander.archetype ?? null);
      }
      setValue("");
      setChosen(null);
      setStage("done");
    } catch {
      /* shown on the confirmation, from the mutation's own error */
    } finally {
      saving.current = false;
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next && !busy) onClose(named); }}>
      <DialogContent
        className={cn("max-h-[calc(100dvh-1.5rem)] w-[calc(100vw-1.5rem)] overflow-y-auto border-cyan-300/20 bg-slate-950 text-white", stage === "doctrine" ? "max-w-5xl" : stage === "transmission" ? "max-w-3xl p-0 sm:rounded-2xl" : "max-w-lg")}
        // A stray click beside the window must not throw the player out halfway through.
        onInteractOutside={(event) => event.preventDefault()}
        data-testid="commander-ceremony"
      >
        {stage === "transmission" && <Transmission mode={mode} facts={facts} onBegin={() => setStage("naming")} onLater={() => onClose(null)} />}
        {stage === "naming" && (
          <Naming mode={mode} value={value} onChange={setValue} onNext={() => setStage("doctrine")} onLater={() => onClose(null)} />
        )}
        {stage === "doctrine" && checked.ok && (
          <DoctrineStep
            name={named?.name ?? checked.name}
            chosen={chosen}
            onChoose={setChosen}
            // A saved name cannot be edited here any more, so there is nothing to go back to.
            onBack={named ? undefined : () => setStage("naming")}
            onNext={() => setStage("confirm")}
            onLater={() => { setChosen(null); setStage("confirm"); }}
          />
        )}
        {stage === "confirm" && checked.ok && (
          <Confirmation
            name={named?.name ?? checked.name}
            chosen={chosen}
            nameSaved={!!named}
            busy={busy}
            error={name.isError ? describeNamingError(name.error) : doctrine.isError
              ? `Your Commander is named, but the doctrine was not saved. Press Confirm to try again, or finish and choose it later.`
              : null}
            onBack={() => { name.reset(); doctrine.reset(); setStage("doctrine"); }}
            onConfirm={() => void confirm()}
            onFinish={named ? () => onClose(named) : undefined}
          />
        )}
        {stage === "done" && named && <Reporting commander={named} archetype={sealed} onContinue={() => onClose(named)} />}
      </DialogContent>
    </Dialog>
  );
}

function Progress({ step }: { step: 1 | 2 | 3 }) {
  return (
    <p className="text-center font-mono text-[11px] uppercase tracking-[0.2em] text-cyan-200/70" data-testid="ceremony-progress">
      Step {step} of 3
    </p>
  );
}

/** One sentence about the player's own civilization; nothing is said that is not so. */
export function personalLine(facts: PersonalCommanderCeremonyProps["facts"]): string | null {
  if (!facts) return null;
  const land = facts.plots > 0 ? `You hold ${facts.plots === 1 ? "one plot" : `${facts.plots} plots`}` : null;
  if (facts.faction) return land ? `${land} under the colours of ${facts.faction}.` : `You have joined ${facts.faction}. Your first land is waiting.`;
  return land && `${land} and answer to no faction.`;
}

function Transmission({ mode, facts, onBegin, onLater }: { mode: "new" | "returning"; facts: PersonalCommanderCeremonyProps["facts"]; onBegin: () => void; onLater: () => void }) {
  const colour = factionColour(facts?.faction), own = personalLine(facts), lines = [...TRANSMISSION[mode], ...(own ? [own] : [])];
  return (
    <div className="grid overflow-hidden sm:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] sm:rounded-2xl" data-testid="ceremony-transmission">
      <div className="holo relative h-56 overflow-hidden bg-slate-950 sm:h-[26rem]" style={{ "--holo": colour } as React.CSSProperties} aria-hidden>
        <div className="holo-figure absolute inset-0"><CommanderPortrait commander={{ id: "signal", name: "Your", tier: "sentinel" }} archetype={null} featured className="scale-[1.95] origin-[52%_24%]" /></div>
        <div className="holo-tint absolute inset-0" /><div className="holo-lines absolute inset-0" /><div className="holo-sweep absolute inset-x-0 h-24" />
        <div className="absolute inset-0 bg-gradient-to-t from-slate-950 via-transparent to-slate-950/30 sm:bg-gradient-to-r sm:from-transparent sm:via-transparent sm:to-slate-950" />
        <FactionMark faction={facts?.faction} className="holo-mark absolute bottom-4 left-4 h-14 w-14" />
      </div>
      <div className="relative flex flex-col justify-center gap-5 p-6 sm:p-8">
        <DialogTitle className="flex items-center gap-2 text-left font-display text-lg font-bold leading-tight"><span aria-hidden className="holo-live h-2 w-2 rounded-full" style={{ background: colour }} />Frontier Command is calling</DialogTitle>
        <DialogDescription asChild>
          <div className="space-y-2.5 text-[15px] leading-relaxed text-white/90">
            {lines.map((line, i) => (
              <p key={line} className="commander-line" style={{ animationDelay: `${0.2 + i * 0.6}s` }}>{line}</p>
            ))}
          </div>
        </DialogDescription>
        {/* The buttons do not wait for the lines: nobody should have to sit through an animation to go on. */}
        <div className="flex flex-col gap-2 sm:flex-row">
          <button type="button" autoFocus onClick={onBegin} className={PRIMARY} data-testid="ceremony-begin">Answer the call</button>
          <button type="button" onClick={onLater} className={cn("min-h-11 rounded-lg px-4 text-sm text-white/75 hover:text-white", FOCUS)} data-testid="ceremony-later-intro">Later</button>
        </div>
      </div>
    </div>
  );
}

function Naming({ mode, value, onChange, onNext, onLater }: {
  mode: "new" | "returning"; value: string; onChange: (value: string) => void; onNext: () => void; onLater: () => void;
}) {
  const checked = validateCommanderName(value);
  const copy = COPY[mode];
  return (
    <form onSubmit={(event) => { event.preventDefault(); if (checked.ok) onNext(); }} className="space-y-4">
      <Progress step={1} />
      <div className="space-y-2 text-center">
        <span className="mx-auto grid h-12 w-12 place-items-center rounded-full border border-amber-200/40 bg-amber-200/10 text-amber-100"><Crown className="h-6 w-6" /></span>
        <DialogTitle className="text-xl">{copy.title}</DialogTitle>
        <DialogDescription className="text-sm leading-relaxed text-white/75">{copy.lead}</DialogDescription>
      </div>
      <div>
        <label htmlFor="commander-name" className="mb-1 block text-xs text-white/70">Commander&rsquo;s name</label>
        <input
          id="commander-name"
          data-testid="commander-name-input"
          autoFocus
          autoComplete="off"
          value={value}
          maxLength={COMMANDER_NAME_MAX + 8}
          onChange={(event) => onChange(event.target.value)}
          aria-describedby="commander-name-hint"
          aria-invalid={value.length > 0 && !checked.ok}
          className="w-full rounded-md border border-white/25 bg-black/40 px-3 py-2.5 text-base text-white outline-none placeholder:text-white/45 focus-visible:ring-2 focus-visible:ring-cyan-200"
          placeholder="2 to 24 characters"
        />
        <p id="commander-name-hint" role="status" className="mt-1 min-h-5 text-xs text-rose-200" data-testid="commander-name-hint">
          {value.length > 0 && !checked.ok ? checked.error : ""}
        </p>
        <div className="mt-1 flex flex-wrap gap-1.5" role="group" aria-label="Suggested names">
          {SUGGESTED_NAMES.map((suggestion) => (
            <button key={suggestion} type="button" onClick={() => onChange(suggestion)} className={cn("min-h-8 rounded-full border border-white/20 px-3 text-xs text-white/75 hover:border-white/50 hover:text-white", FOCUS)}>{suggestion}</button>
          ))}
        </div>
      </div>
      <ul className="space-y-1 text-xs leading-relaxed text-white/65">
        <li>Free forever. Never bought, sold, transferred or lost.</li>
        <li>You can rename them later from the Commander panel.</li>
        <li>Officers (Commander NFTs) are optional extras, not a requirement to play.</li>
      </ul>
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <button type="button" onClick={onLater} className={SECONDARY} data-testid="ceremony-later">Later</button>
        <button type="submit" disabled={!checked.ok} className={PRIMARY} data-testid="ceremony-submit">Next: doctrine</button>
      </div>
    </form>
  );
}

function DoctrineStep({ name, chosen, onChoose, onBack, onNext, onLater }: {
  name: string; chosen: Archetype | null; onChoose: (id: Archetype) => void; onBack?: () => void; onNext: () => void; onLater: () => void;
}) {
  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const at = chosen ? ARCHETYPES.indexOf(chosen) : step > 0 ? -1 : 0;
    const next = ARCHETYPES[(at + step + ARCHETYPES.length) % ARCHETYPES.length];
    onChoose(next);
    event.currentTarget.querySelector<HTMLElement>(`[data-testid="ceremony-doctrine-${next}"]`)?.focus();
  };
  return (
    <div className="space-y-4" data-testid="ceremony-doctrine-step">
      <Progress step={2} />
      <div className="space-y-1 text-center">
        <DialogTitle className="text-xl">How does {name} lead?</DialogTitle>
        <DialogDescription className="mx-auto max-w-2xl text-sm leading-relaxed text-white/75">{DOCTRINE_EFFECT} Pick the one you like.</DialogDescription>
      </div>
      <div role="radiogroup" aria-label="Doctrine" onKeyDown={onKeyDown} className="grid gap-2 sm:grid-cols-5 sm:gap-3">
        {ARCHETYPES.map((id, i) => {
          const d = DOCTRINES[id];
          const selected = chosen === id;
          return (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={selected}
              tabIndex={selected || (!chosen && i === 0) ? 0 : -1}
              onClick={() => onChoose(id)}
              data-testid={`ceremony-doctrine-${id}`}
              className={cn(
                "group relative flex min-h-16 items-center gap-3 overflow-hidden rounded-xl border bg-slate-900 p-2 text-left sm:h-56 sm:flex-col sm:items-stretch sm:justify-end sm:p-0 [@media(max-height:760px)]:sm:h-44",
                "motion-safe:transition-[transform,opacity] motion-safe:duration-300", FOCUS,
                selected ? "sm:-translate-y-1" : cn("border-white/15 hover:border-white/50", chosen && "opacity-60 hover:opacity-100"),
              )}
              style={selected ? { borderColor: d.accent, boxShadow: `0 0 0 1px ${d.accent}, 0 0 34px ${d.accent}66` } : undefined}
            >
              <span className="h-14 w-14 shrink-0 overflow-hidden rounded-md sm:absolute sm:inset-0 sm:h-full sm:w-full sm:rounded-none">
                <CommanderPortrait commander={{ id, name: d.name, tier: "sentinel" }} archetype={id} className="motion-safe:transition-transform motion-safe:duration-500 sm:group-hover:scale-105" />
              </span>
              <span aria-hidden className="absolute inset-0 hidden bg-gradient-to-t from-slate-950 via-slate-950/50 to-transparent sm:block" />
              <span className="relative flex min-w-0 flex-1 items-center gap-2 sm:flex-none sm:flex-col sm:gap-1 sm:p-2.5 sm:text-center">
                <DoctrineEmblem id={id} className="h-10 w-10 sm:h-12 sm:w-12" />
                <span className="min-w-0">
                  <span className="block text-base font-bold leading-tight" style={{ color: d.accent }}>{d.name}</span>
                  <span className="block text-xs leading-snug text-white/75 sm:hidden lg:block lg:min-h-[2lh]">{d.focus}</span>
                </span>
              </span>
              {selected && <span className="absolute right-2 top-2 grid h-6 w-6 place-items-center rounded-full bg-white text-slate-950"><Check className="h-4 w-4" aria-hidden /></span>}
            </button>
          );
        })}
      </div>
      {chosen ? <DoctrineDetail key={chosen} id={chosen} /> : (
        <p className="grid min-h-24 place-items-center rounded-xl border border-dashed border-white/20 p-4 text-center text-sm text-white/65">Choose a doctrine to read about it.</p>
      )}
      <p className="flex items-start gap-2 text-xs leading-relaxed text-white/70"><LockKeyhole className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />{DOCTRINE_PERMANENT}</p>
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        {onBack && <button type="button" onClick={onBack} className={cn(SECONDARY, "sm:mr-auto")} data-testid="ceremony-doctrine-back">Back</button>}
        <button type="button" onClick={onLater} className={SECONDARY} data-testid="ceremony-doctrine-later">Decide later</button>
        <button type="button" disabled={!chosen} onClick={onNext} className={PRIMARY} data-testid="ceremony-doctrine-next">{chosen ? `Next with ${DOCTRINES[chosen].name}` : "Next"}</button>
      </div>
    </div>
  );
}

function DoctrineDetail({ id }: { id: Archetype }) {
  const d = DOCTRINES[id];
  const { strong, weak } = doctrineLeanings(id);
  return (
    <div
      className="guide-pop grid gap-x-6 gap-y-3 rounded-xl border p-4 text-sm leading-relaxed md:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]"
      style={{ borderColor: `${d.accent}66`, background: `linear-gradient(100deg, ${d.accent}1f, rgba(2,6,23,0.4) 60%)` }}
      aria-live="polite" data-testid="ceremony-doctrine-detail"
    >
      <div className="min-w-0 space-y-2">
        <div className="flex items-center gap-3">
          <DoctrineEmblem id={id} className="h-12 w-12" />
          <div className="min-w-0">
            <h3 className="text-xl font-bold leading-tight" style={{ color: d.accent }}>{d.name}</h3>
            <p className="text-xs text-white/70">{d.specialization}</p>
          </div>
        </div>
        <p className="text-base text-white/90">{d.summary}</p>
        <p className="text-white/75"><span className="font-semibold text-white">Suits you if:</span> {d.suits}</p>
      </div>
      <dl className="min-w-0 space-y-2">
        <div><dt className="text-xs font-semibold text-white/65">In briefings they say</dt><dd className="italic text-white/90">&ldquo;{d.voice}&rdquo;</dd></div>
        <div><dt className="text-xs font-semibold text-emerald-200">Strong character traits</dt><dd className="text-white/85">{strong.map((t) => t.name).join(", ")}</dd></div>
        <div><dt className="text-xs font-semibold text-rose-200">Weaker traits</dt><dd className="text-white/85">{weak.map((t) => t.name).join(", ")}</dd></div>
      </dl>
    </div>
  );
}

function Confirmation({ name, chosen, nameSaved, busy, error, onBack, onConfirm, onFinish }: {
  name: string; chosen: Archetype | null; nameSaved: boolean; busy: boolean; error: string | null;
  onBack: () => void; onConfirm: () => void; onFinish?: () => void;
}) {
  const d = chosen ? DOCTRINES[chosen] : null;
  return (
    <div className="space-y-4" data-testid="ceremony-confirm-step">
      <Progress step={3} />
      <DialogTitle className="text-center text-xl">Put {name} in command?</DialogTitle>
      <div className="flex items-center gap-4 rounded-xl border border-white/15 bg-black/30 p-3">
        <span className="h-24 w-20 shrink-0 overflow-hidden rounded-lg bg-slate-900"><CommanderPortrait commander={{ id: "new", name, tier: "sentinel" }} archetype={chosen} /></span>
        <dl className="min-w-0 space-y-2 text-sm">
          <div><dt className="text-xs text-white/65">Commander</dt><dd className="break-words text-base font-semibold">{name}</dd></div>
          <div><dt className="text-xs text-white/65">Doctrine</dt><dd className="flex items-center gap-2 font-semibold" style={d ? { color: d.accent } : undefined}>{chosen && <DoctrineEmblem id={chosen} className="h-8 w-8" />}{d ? d.name : "Not chosen yet"}</dd></div>
        </dl>
      </div>
      <DialogDescription asChild>
        <ul className="space-y-1.5 text-sm leading-relaxed text-white/75">
          <li>The name is free and can be changed later.</li>
          <li>{d ? <><strong className="text-white">{d.name} is permanent.</strong> Go back now if you are not sure.</> : "You can choose a doctrine any time in the Commander panel."}</li>
          <li>Next: find your first territory. The first one is free.</li>
        </ul>
      </DialogDescription>
      {error && <p role="alert" className="rounded-lg border border-rose-300/40 bg-rose-500/10 p-3 text-sm text-rose-100" data-testid="ceremony-error">{error}</p>}
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <button type="button" onClick={onBack} disabled={busy} className={cn(SECONDARY, "sm:mr-auto")} data-testid="ceremony-confirm-back">Back</button>
        {nameSaved && onFinish && <button type="button" onClick={onFinish} disabled={busy} className={SECONDARY} data-testid="ceremony-finish">Finish without it</button>}
        <button type="button" onClick={onConfirm} disabled={busy} className={PRIMARY} data-testid="ceremony-confirm">{busy ? "Saving…" : "Confirm"}</button>
      </div>
    </div>
  );
}

function Reporting({ commander, archetype, onContinue }: { commander: PersonalCommander; archetype: Archetype | null; onContinue: () => void }) {
  const d = archetype ? DOCTRINES[archetype] : null;
  return (
    <div className="space-y-4 text-center" data-testid="ceremony-named">
      <span className="mx-auto block h-28 w-24 overflow-hidden rounded-xl border bg-slate-900" style={{ borderColor: d?.accent ?? "rgba(253,230,138,.4)" }}>
        <CommanderPortrait commander={{ id: commander.id, name: commander.name, tier: "sentinel" }} archetype={archetype} />
      </span>
      <DialogTitle className="text-xl">Commander {commander.name} reporting</DialogTitle>
      <DialogDescription className="text-sm leading-relaxed text-white/80">
        {d ? <>&ldquo;{d.voice}&rdquo; {d.name} doctrine is in place. </> : null}
        Your first order: find a place to settle. {commander.name} will remember every campaign from here on.
      </DialogDescription>
      <button type="button" autoFocus onClick={onContinue} className={PRIMARY} data-testid="ceremony-continue">To the planet</button>
    </div>
  );
}
