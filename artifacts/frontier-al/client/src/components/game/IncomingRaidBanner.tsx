/** Tells a defender that a main plot is being raided for as long as the battle runs, and afterwards how it ended. Both open that battle. */
import { useEffect, useState } from "react";
import { Link } from "wouter";
import { ShieldAlert, ShieldCheck, X } from "lucide-react";
import type { Battle, GameState } from "@shared/schema";
import { serverNow } from "@/lib/serverClock";

const box = "raid-notice absolute left-1/2 top-28 z-40 flex -translate-x-1/2 items-center gap-3 border bg-black/90 px-4 py-2 text-sm shadow-lg";

export function incomingRaids(battles: readonly Battle[], playerId: string | undefined, now: number): Battle[] {
  return playerId ? battles.filter((b) => b.defenderId === playerId && b.status === "pending" && b.resolveTs > now).sort((a, b) => a.resolveTs - b.resolveTs) : [];
}

/** Raids on this player that ended after `seenUpTo`, the newest first. */
export function endedRaids(battles: readonly Battle[], playerId: string | undefined, seenUpTo: number): Battle[] {
  return playerId ? battles.filter((b) => b.defenderId === playerId && b.status === "resolved" && b.resolveTs > seenUpTo).sort((a, b) => b.resolveTs - a.resolveTs) : [];
}

const seenKey = (playerId: string) => `raid_reports_seen:${playerId}`;
const readSeen = (playerId: string | undefined) => (playerId && typeof localStorage !== "undefined" ? Number(localStorage.getItem(seenKey(playerId))) || 0 : 0);
export function markRaidsSeen(playerId: string, upTo: number): void {
  if (upTo > readSeen(playerId)) localStorage.setItem(seenKey(playerId), String(upTo));
}

export function IncomingRaidBanner({ state, playerId, now = serverNow, seenUpTo, onOpen }: {
  state: Pick<GameState, "battles" | "players" | "parcels">; playerId: string | undefined; now?: () => number;
  /** Overrides what this browser remembers. */
  seenUpTo?: number;
  /** Opens the battle where the player is; without it the links lead to the Battlefront page. */
  onOpen?: (battleId: string) => void;
}) {
  const [, tick] = useState(0);
  const raids = incomingRaids(state.battles, playerId, now());
  const active = raids.length > 0;
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => tick((n) => n + 1), 1_000);
    return () => clearInterval(timer);
  }, [active]);
  const ended = active ? [] : endedRaids(state.battles, playerId, seenUpTo ?? readSeen(playerId));
  const raid = raids[0] ?? ended[0];
  if (!raid) return null;
  const left = Math.ceil((raid.resolveTs - now()) / 1_000);
  const attacker = state.players.find((p) => p.id === raid.attackerId)?.name ?? "A rival";
  const plotId = state.parcels.find((p) => p.id === raid.targetParcelId)?.plotId;
  const plot = plotId === undefined ? "plot" : `plot #${plotId}`;
  const open = (e: { preventDefault(): void }) => { if (onOpen) { e.preventDefault(); onOpen(raid.id); } };
  const address = `/battle-planner?battle=${encodeURIComponent(raid.id)}`;
  if (!active) {
    const held = raid.outcome === "defender_wins";
    const seen = () => { markRaidsSeen(playerId!, raid.resolveTs); tick((n) => n + 1); };
    return (
      <div role="status" data-testid="raid-report" className={`${box} ${held ? "border-emerald-500/60 text-emerald-100" : "border-amber-500/60 text-amber-100"}`}>
        {held ? <ShieldCheck className="h-5 w-5 shrink-0 text-emerald-400" aria-hidden="true" /> : <ShieldAlert className="h-5 w-5 shrink-0 text-amber-400" aria-hidden="true" />}
        <span className="min-w-0">
          <strong>{held ? `P${plot.slice(1)} held against ${attacker}` : `${attacker} raided ${plot}. It is still yours.`}</strong>
          {ended.length > 1 && <span className="opacity-80"> · {ended.length - 1} earlier</span>}
        </span>
        <Link href={address} onClick={(e) => { seen(); open(e); }} className="shrink-0 border border-current px-3 py-1 font-semibold hover:bg-white/10" data-testid="raid-report-open">Report</Link>
        <button type="button" aria-label="Dismiss" onClick={seen} className="shrink-0 p-1 hover:bg-white/10"><X className="h-4 w-4" /></button>
      </div>
    );
  }
  return (
    <div role="alert" data-testid="incoming-raid"
      className={`${box} border-red-500/60 text-red-100`}>
      <ShieldAlert className="h-5 w-5 shrink-0 text-red-400" aria-hidden="true" />
      <span className="min-w-0">
        <strong>{attacker} is raiding {plot}</strong>
        {raids.length > 1 && <span className="text-red-200/80"> · {raids.length - 1} more</span>}
      </span>
      {/* The countdown changes every second: read once with the alert, not again. */}
      <span className="font-mono tabular-nums" aria-live="off">{Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}</span>
      <Link href={address} onClick={open} className="shrink-0 bg-red-600 px-3 py-1 font-semibold text-white hover:bg-red-500" data-testid="incoming-raid-open">
        Defend
      </Link>
    </div>
  );
}
