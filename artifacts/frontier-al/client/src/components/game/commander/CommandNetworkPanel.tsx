import { useState } from "react";
import { Crown, Shield, Star } from "lucide-react";
import type { Archetype } from "@shared/commanderGenesisCatalog";
import { COMMANDER_NAME_MAX, validateCommanderName, type PersonalCommander } from "@shared/personalCommander";
import { COMMANDER_INFO, type CommanderAvatar, type CommanderTier } from "@shared/schema";
import { describeNamingError, requestCommanderNaming, useRenamePersonalCommander } from "@/lib/personalCommander";
import { serverNow } from "@/lib/serverClock";
import { cn } from "@/lib/utils";
import { TIER_COLORS, formatCountdown } from "./shared";

const DOCTRINE_NAMES: Record<Archetype, string> = {
  sentinel: "Sentinel doctrine",
  phantom: "Phantom doctrine",
  reaper: "Reaper doctrine",
  architect: "Architect doctrine",
  diplomat: "Diplomat doctrine",
};

export interface CommandNetworkPanelProps {
  /** The signed-in player; scopes the cached Commander after a rename. */
  playerId: string;
  /** undefined while loading, null when the player has not named a Commander yet. */
  personalCommander: PersonalCommander | null | undefined;
  officers: CommanderAvatar[];
  territoryCount: number;
  activeBattles: number;
  /** The first Officer a player can acquire; hidden for a player who is not signed in with a wallet-free account. */
  onGetOfficer?: () => void;
  className?: string;
}

export function RenameForm({ playerId, commander, onDone }: { playerId: string; commander: PersonalCommander; onDone: () => void }) {
  const rename = useRenamePersonalCommander(playerId);
  const [value, setValue] = useState(commander.name);
  const checked = validateCommanderName(value);
  const unchanged = checked.ok && checked.name === commander.name;
  return (
    <form
      className="mt-2 space-y-1.5"
      onSubmit={(event) => {
        event.preventDefault();
        if (!checked.ok || unchanged) return;
        rename.mutate(checked.name, { onSuccess: onDone });
      }}
    >
      <label className="block text-[10px] uppercase tracking-wide text-white/50" htmlFor="rename-commander">Commander name</label>
      <input
        id="rename-commander"
        value={value}
        maxLength={COMMANDER_NAME_MAX + 8}
        onChange={(event) => { setValue(event.target.value); rename.reset(); }}
        className="w-full rounded-md border border-white/15 bg-black/40 px-2.5 py-2 text-sm text-white outline-none focus-visible:ring-2 focus-visible:ring-cyan-200"
        autoComplete="off"
      />
      <p role="status" className="min-h-4 text-[10px] text-rose-200">{!checked.ok ? checked.error : rename.isError ? describeNamingError(rename.error) : ""}</p>
      <div className="flex gap-2">
        <button type="submit" disabled={!checked.ok || unchanged || rename.isPending} className="min-h-9 rounded-md bg-cyan-100 px-3 text-xs font-bold text-slate-950 disabled:opacity-50">{rename.isPending ? "Saving…" : "Save name"}</button>
        <button type="button" onClick={onDone} className="min-h-9 rounded-md border border-white/15 px-3 text-xs text-white/75">Cancel</button>
      </div>
    </form>
  );
}

/** Deployment state of an Officer, read from the data the server already sends. */
function officerStatus(officer: CommanderAvatar): { label: string; tone: "ready" | "deployed" } {
  const until = officer.lockedUntil;
  if (typeof until === "number" && until > serverNow()) return { label: `Deployed · ${formatCountdown(until - serverNow())}`, tone: "deployed" };
  return { label: "Available", tone: "ready" };
}

/**
 * The command structure at a glance: the player's personal Commander on top, their Officers below.
 * Officer-to-territory assignment is not built yet, so every Officer is shown as unassigned rather than guessed.
 */
export function CommandNetworkPanel({ playerId, personalCommander, officers, territoryCount, activeBattles, onGetOfficer, className }: CommandNetworkPanelProps) {
  const [renaming, setRenaming] = useState(false);
  return (
    <section aria-label="Command network" data-testid="command-network" className={cn("rounded-xl border border-cyan-300/15 bg-slate-950/70 p-3", className)}>
      <p className="text-[9px] font-semibold uppercase tracking-[.22em] text-cyan-100/60">Command network</p>

      {/* Personal Commander: always first. */}
      <div className="mt-2 rounded-lg border border-amber-200/20 bg-amber-100/[.04] p-3" data-testid="personal-commander-card">
        <div className="flex items-start gap-2.5">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-amber-200/30 bg-amber-200/10 text-amber-100"><Crown className="h-4 w-4" /></span>
          <div className="min-w-0 flex-1">
            {personalCommander === undefined ? (
              <p className="text-sm text-white/60">Reaching your Commander…</p>
            ) : personalCommander === null ? (
              <>
                <p className="text-sm font-semibold text-white">Your Commander is waiting for a name</p>
                <p className="mt-0.5 text-[11px] leading-relaxed text-white/60">Free, yours for good, and no wallet needed. Naming your Commander lets you launch attacks and starts your civilization&rsquo;s story.</p>
                <button type="button" onClick={requestCommanderNaming} className="mt-2 min-h-9 rounded-md bg-amber-100 px-3 text-xs font-bold text-slate-950 hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-100" data-testid="command-network-name">Name your Commander</button>
              </>
            ) : (
              <>
                <div className="flex flex-wrap items-baseline gap-x-2">
                  <p className="truncate text-sm font-semibold text-white" data-testid="personal-commander-name">{personalCommander.name}</p>
                  <span className="text-[9px] uppercase tracking-wider text-amber-100/70">Personal Commander</span>
                </div>
                <p className="mt-0.5 text-[10px] text-white/55">
                  {personalCommander.archetype ? DOCTRINE_NAMES[personalCommander.archetype] : "No doctrine yet — choose one below"} · {territoryCount} {territoryCount === 1 ? "territory" : "territories"} · {activeBattles} active {activeBattles === 1 ? "battle" : "battles"}
                </p>
                <p className="mt-1 text-[9px] leading-relaxed text-white/40">Free and tied to your account. It cannot be bought, sold, transferred or lost, and what it remembers stays private to you.</p>
                {renaming ? <RenameForm playerId={playerId} commander={personalCommander} onDone={() => setRenaming(false)} /> : (
                  <button type="button" onClick={() => setRenaming(true)} className="mt-1.5 text-[10px] text-cyan-100/80 underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-cyan-100">Rename</button>
                )}
              </>
            )}
          </div>
        </div>
      </div>

      {/* Officers: below, optional, and explained. */}
      <div className="mt-3" data-testid="officers-list">
        <div className="flex items-end justify-between gap-2">
          <p className="text-[10px] font-semibold uppercase tracking-wide text-white/70">Officers <span className="font-normal text-white/40">· {officers.length}</span></p>
          {onGetOfficer && <button type="button" onClick={onGetOfficer} className="text-[10px] text-cyan-100/80 underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-cyan-100">Get an Officer</button>}
        </div>
        {officers.length === 0 ? (
          <p className="mt-1.5 rounded-md border border-white/10 bg-black/20 p-2.5 text-[10px] leading-relaxed text-white/55">
            <Shield className="mr-1 inline h-3 w-3 -translate-y-px text-white/40" />
            No Officers yet. Officers are optional Commander NFTs: each adds an attack bonus and lets you run more attacks at once. You can play, build and attack without one.
          </p>
        ) : (
          <ul className="mt-1.5 space-y-1.5">
            {officers.map((officer) => {
              const tier = officer.tier as CommanderTier;
              const status = officerStatus(officer);
              return (
                <li key={officer.id} className="flex items-center gap-2 rounded-md border border-white/10 bg-black/20 px-2.5 py-2" data-testid={`officer-row-${officer.id}`}>
                  <Star className="h-3.5 w-3.5 shrink-0" style={{ color: TIER_COLORS[tier] }} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-semibold text-white/90">{officer.name}</p>
                    <p className="text-[9px] text-white/45">{COMMANDER_INFO[tier]?.name ?? tier} Officer · +{officer.attackBonus} attack · up to {COMMANDER_INFO[tier]?.maxConcurrentAttacks ?? 1} at once · Unassigned</p>
                  </div>
                  <span className={cn("shrink-0 text-[9px] font-semibold uppercase tracking-wide", status.tone === "ready" ? "text-emerald-300" : "text-amber-300")}>{status.label}</span>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
