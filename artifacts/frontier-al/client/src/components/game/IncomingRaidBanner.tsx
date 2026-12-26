/** Tells a defender, for as long as the battle runs, that a main plot is being raided, and opens that battle. */
import { useEffect, useState } from "react";
import { Link } from "wouter";
import { ShieldAlert } from "lucide-react";
import type { Battle, GameState } from "@shared/schema";
import { serverNow } from "@/lib/serverClock";

export function incomingRaids(battles: readonly Battle[], playerId: string | undefined, now: number): Battle[] {
  return playerId ? battles.filter((b) => b.defenderId === playerId && b.status === "pending" && b.resolveTs > now).sort((a, b) => a.resolveTs - b.resolveTs) : [];
}

export function IncomingRaidBanner({ state, playerId, now = serverNow }: {
  state: Pick<GameState, "battles" | "players" | "parcels">; playerId: string | undefined; now?: () => number;
}) {
  const [, tick] = useState(0);
  const raids = incomingRaids(state.battles, playerId, now());
  const active = raids.length > 0;
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => tick((n) => n + 1), 1_000);
    return () => clearInterval(timer);
  }, [active]);
  if (!active) return null;

  const [raid] = raids;
  const left = Math.ceil((raid.resolveTs - now()) / 1_000);
  const attacker = state.players.find((p) => p.id === raid.attackerId)?.name ?? "A rival";
  const plotId = state.parcels.find((p) => p.id === raid.targetParcelId)?.plotId;
  return (
    <div role="alert" data-testid="incoming-raid"
      className="absolute left-1/2 top-28 z-40 flex -translate-x-1/2 items-center gap-3 border border-red-500/60 bg-black/90 px-4 py-2 text-sm text-red-100 shadow-lg">
      <ShieldAlert className="h-5 w-5 shrink-0 text-red-400" aria-hidden="true" />
      <span className="min-w-0">
        <strong>{attacker} is raiding plot{plotId === undefined ? "" : ` #${plotId}`}</strong>
        {raids.length > 1 && <span className="text-red-200/80"> · {raids.length - 1} more</span>}
      </span>
      {/* The countdown changes every second: read once with the alert, not again. */}
      <span className="font-mono tabular-nums" aria-live="off">{Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}</span>
      <Link href={`/battle-planner?battle=${encodeURIComponent(raid.id)}`} className="shrink-0 bg-red-600 px-3 py-1 font-semibold text-white hover:bg-red-500" data-testid="incoming-raid-open">
        Defend
      </Link>
    </div>
  );
}
