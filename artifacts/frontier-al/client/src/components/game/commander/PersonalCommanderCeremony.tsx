import { useEffect, useState } from "react";
import { Crown } from "lucide-react";
import { COMMANDER_NAME_MAX, validateCommanderName, type PersonalCommander } from "@shared/personalCommander";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { describeNamingError, useNamePersonalCommander } from "@/lib/personalCommander";

/** Starting points only; the player types their own. All pass the same validation as a typed name. */
export const SUGGESTED_NAMES = ["Vesper", "Halcyon", "Ostrava", "Marrow", "Isolde", "Corvin"] as const;

export interface PersonalCommanderCeremonyProps {
  /** The signed-in player; scopes the cached Commander once named. */
  playerId: string;
  open: boolean;
  /** "new": first visit of a new player. "returning": an existing player is meeting their Commander. */
  mode: "new" | "returning";
  /** Player pressed Later, Escape or Continue. The parent decides whether to ask again. */
  onClose: (named: PersonalCommander | null) => void;
  /** After naming, "Choose a doctrine" opens the Commander panel. */
  onChooseDoctrine?: () => void;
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

export function PersonalCommanderCeremony({ playerId, open, mode, onClose, onChooseDoctrine }: PersonalCommanderCeremonyProps) {
  const name = useNamePersonalCommander(playerId);
  const [value, setValue] = useState("");
  const [named, setNamed] = useState<PersonalCommander | null>(null);
  const [stage, setStage] = useState<"transmission" | "naming">("transmission");
  const checked = validateCommanderName(value);
  const copy = COPY[mode];

  useEffect(() => {
    if (open) { setValue(""); setNamed(null); setStage("transmission"); name.reset(); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!checked.ok || name.isPending) return;
    name.mutate(checked.name, { onSuccess: (result) => setNamed(result.commander) });
  };

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onClose(named); }}>
      <DialogContent className="max-w-md border-cyan-300/20 bg-slate-950 text-white" data-testid="commander-ceremony">
        {!named && stage === "transmission" ? (
          <div className="relative space-y-5 overflow-hidden py-2 text-center" data-testid="ceremony-transmission">
            <div aria-hidden className="pointer-events-none absolute inset-0 bg-[repeating-linear-gradient(0deg,rgba(103,232,249,0.05)_0px,rgba(103,232,249,0.05)_1px,transparent_1px,transparent_3px)]" />
            <div className="relative mx-auto h-20 w-20">
              <span aria-hidden className="commander-emblem-ring absolute inset-0 rounded-full border border-amber-200/50" />
              <span aria-hidden className="commander-emblem-ring absolute inset-0 rounded-full border border-cyan-200/40 [animation-delay:1.2s]" />
              <span className="absolute inset-2 grid place-items-center rounded-full border border-amber-200/50 bg-gradient-to-b from-amber-200/20 to-slate-950 text-amber-100 shadow-[0_0_30px_rgba(251,191,36,0.25)]"><Crown className="h-8 w-8" /></span>
            </div>
            <DialogTitle className="relative font-mono text-[10px] uppercase tracking-[0.35em] text-cyan-200/80">Frontier Command · priority channel</DialogTitle>
            <DialogDescription asChild>
              <div className="relative space-y-2 text-sm leading-relaxed text-white/80">
                {TRANSMISSION[mode].map((line, i) => (
                  <p key={i} className="commander-line" style={{ animationDelay: `${0.3 + i * 0.9}s` }}>{line}</p>
                ))}
              </div>
            </DialogDescription>
            <div className="relative flex flex-col gap-2 sm:flex-row sm:justify-center">
              <button type="button" autoFocus onClick={() => setStage("naming")} className="commander-line min-h-11 rounded-lg bg-amber-100 px-5 text-xs font-bold uppercase tracking-wider text-slate-950 hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-100" style={{ animationDelay: `${0.3 + TRANSMISSION[mode].length * 0.9}s` }} data-testid="ceremony-begin">Answer the call</button>
              <button type="button" onClick={() => onClose(null)} className="min-h-11 rounded-lg px-4 text-xs text-white/55 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/50" data-testid="ceremony-later-intro">Later</button>
            </div>
          </div>
        ) : named ? (
          <div className="space-y-4 text-center" data-testid="ceremony-named">
            <span className="mx-auto grid h-12 w-12 place-items-center rounded-full border border-amber-200/40 bg-amber-200/10 text-amber-100 motion-safe:animate-pulse"><Crown className="h-6 w-6" /></span>
            <DialogTitle className="text-xl">Commander {named.name} reporting</DialogTitle>
            <DialogDescription className="text-sm leading-relaxed text-white/70">
              Your Commander is in post. You can launch attacks now — no wallet and no NFT needed, one attack at a time — and from here on they will remember your first settlement, your battles and the Officers you assign.
            </DialogDescription>
            <div className="flex flex-col gap-2 sm:flex-row sm:justify-center">
              {onChooseDoctrine && (
                <button type="button" onClick={() => { onClose(named); onChooseDoctrine(); }} className="min-h-10 rounded-lg bg-cyan-100 px-4 text-xs font-bold text-slate-950 hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-100" data-testid="ceremony-doctrine">Choose a doctrine</button>
              )}
              <button type="button" onClick={() => onClose(named)} className="min-h-10 rounded-lg border border-white/20 px-4 text-xs text-white/80 hover:bg-white/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/50" data-testid="ceremony-continue">To the planet</button>
            </div>
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-4">
            <div className="space-y-2 text-center">
              <span className="mx-auto grid h-12 w-12 place-items-center rounded-full border border-amber-200/40 bg-amber-200/10 text-amber-100"><Crown className="h-6 w-6" /></span>
              <DialogTitle className="text-xl">{copy.title}</DialogTitle>
              <DialogDescription className="text-sm leading-relaxed text-white/70">{copy.lead}</DialogDescription>
            </div>
            <div>
              <label htmlFor="commander-name" className="mb-1 block text-[10px] uppercase tracking-wide text-white/55">Commander&rsquo;s name</label>
              <input
                id="commander-name"
                data-testid="commander-name-input"
                autoFocus
                autoComplete="off"
                value={value}
                maxLength={COMMANDER_NAME_MAX + 8}
                onChange={(event) => { setValue(event.target.value); name.reset(); }}
                aria-describedby="commander-name-hint"
                aria-invalid={value.length > 0 && !checked.ok}
                className="w-full rounded-md border border-white/20 bg-black/40 px-3 py-2.5 text-base text-white outline-none placeholder:text-white/30 focus-visible:ring-2 focus-visible:ring-cyan-200"
                placeholder="2 to 24 characters"
              />
              <p id="commander-name-hint" role="status" className="mt-1 min-h-4 text-[11px] text-rose-200" data-testid="commander-name-hint">
                {value.length > 0 && !checked.ok ? checked.error : name.isError ? describeNamingError(name.error) : ""}
              </p>
              <div className="mt-1 flex flex-wrap gap-1.5" aria-label="Suggested names">
                {SUGGESTED_NAMES.map((suggestion) => (
                  <button key={suggestion} type="button" onClick={() => { setValue(suggestion); name.reset(); }} className="rounded-full border border-white/15 px-2.5 py-1 text-[11px] text-white/70 hover:border-white/40 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-200">{suggestion}</button>
                ))}
              </div>
            </div>
            <ul className="space-y-1 text-[11px] leading-relaxed text-white/55">
              <li>Free forever. Never bought, sold, transferred or lost.</li>
              <li>You can rename them later from the Commander panel.</li>
              <li>Officers (Commander NFTs) are optional extras, not a requirement to play.</li>
            </ul>
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button type="button" onClick={() => onClose(null)} className="min-h-10 rounded-lg border border-white/15 px-4 text-xs text-white/70 hover:bg-white/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/50" data-testid="ceremony-later">Later</button>
              <button type="submit" disabled={!checked.ok || name.isPending} className="min-h-10 rounded-lg bg-amber-100 px-5 text-xs font-bold text-slate-950 hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-100 disabled:opacity-50" data-testid="ceremony-submit">{name.isPending ? "Taking command…" : "Take command"}</button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
