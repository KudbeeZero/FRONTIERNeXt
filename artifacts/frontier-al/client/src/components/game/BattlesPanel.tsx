import { Swords, Clock, User, Bot, ChevronRight, AlertTriangle, CheckCircle2, Eye, Globe } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";
import { serverNow } from "@/lib/serverClock";
import { useBattleTick } from "@/hooks/useGameSocket";
import type { Battle, GameEvent, Player } from "@shared/schema";
import { useWarNotices } from "@/hooks/useWarNotices";
import { SubplotWarList } from "./SubplotWarList";

interface BattlesPanelProps {
  battles: Battle[];
  events: GameEvent[];
  players: Player[];
  onWatchBattle?: (battleId: string) => void;
  onViewOnGlobe?: (parcelId: string) => void;
  /** Signed-in player: shows their own subplot strikes and defences. */
  playerId?: string;
  className?: string;
}

function BattleCard({
  battle,
  players,
  onWatch,
  onViewOnGlobe,
}: {
  battle: Battle;
  players: Player[];
  onWatch?: (id: string) => void;
  onViewOnGlobe?: (parcelId: string) => void;
}) {
  const attacker = players.find((p) => p.id === battle.attackerId);
  const defender = players.find((p) => p.id === battle.defenderId);
  // Server-authoritative now so the countdown is correct even if the device clock
  // is skewed (battle.resolveTs/startTs are server timestamps). See serverClock.ts.
  const now = serverNow();
  const elapsed = now - battle.startTs;
  const totalDuration = battle.resolveTs - battle.startTs;
  const progress = Math.min(100, (elapsed / totalDuration) * 100);
  const remaining = Math.max(0, battle.resolveTs - now);

  const formatTime = (ms: number) => {
    const minutes = Math.floor(ms / 60000);
    const seconds = Math.floor((ms % 60000) / 1000);
    return `${minutes}m ${seconds}s`;
  };

  return (
    <div
      className={cn(
        "p-3 border border-border rounded-md space-y-2",
        battle.status === "pending" ? "bg-destructive/5 border-destructive/20" : "bg-card"
      )}
      data-testid={`battle-card-${battle.id}`}
    >
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Swords
            className={cn(
              "w-4 h-4",
              battle.status === "pending" ? "text-destructive animate-pulse" : "text-muted-foreground"
            )}
          />
          <span className="font-display text-xs uppercase tracking-wide">#{battle.id.slice(0, 6)}</span>
        </div>
        <Badge
          variant={
            battle.status === "pending"
              ? "destructive"
              : battle.outcome === "attacker_wins"
              ? "default"
              : "secondary"
          }
          className="text-[10px]"
        >
          {battle.status === "pending" ? "LIVE" : battle.outcome === "attacker_wins" ? "WON" : "LOST"}
        </Badge>
      </div>

      <div className="flex items-center justify-between text-xs">
        <div className="flex items-center gap-1.5">
          {attacker?.isAI ? <Bot className="w-3 h-3" /> : <User className="w-3 h-3" />}
          <span className="font-mono truncate max-w-[100px]">{attacker?.name || "?"}</span>
        </div>
        <ChevronRight className="w-3 h-3 text-muted-foreground" />
        <div className="flex items-center gap-1.5">
          <span className="font-mono truncate max-w-[100px]">{defender?.name || "Unclaimed"}</span>
          {defender?.isAI ? <Bot className="w-3 h-3" /> : defender ? <User className="w-3 h-3" /> : null}
        </div>
      </div>

      {battle.status === "pending" && (
        <div className="space-y-1">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span className="flex items-center gap-1">
              <Clock className="w-2.5 h-2.5" /> Resolves in
            </span>
            <span className="font-mono">{formatTime(remaining)}</span>
          </div>
          <Progress value={progress} className="h-1.5" />
        </div>
      )}

      <div className="flex items-center justify-between text-[10px] text-muted-foreground">
        <span>
          ATK <span className="font-mono text-foreground">{Math.round(battle.attackerPower)}</span>
        </span>
        <span>
          DEF <span className="font-mono text-foreground">{Math.round(battle.defenderPower)}</span>
        </span>
      </div>

      {battle.crystalBurned != null && battle.crystalBurned > 0 && (
        <div className="flex items-center gap-1 text-[10px] text-cyan-400">
          <span className="w-2 h-2 rounded-full bg-cyan-400 inline-block" />
          <span className="font-mono">{battle.crystalBurned}</span>
          <span className="text-muted-foreground">crystal burned</span>
        </div>
      )}

      <div className="flex gap-1.5">
        {onViewOnGlobe && (
          <Button
            variant="outline"
            size="sm"
            className="flex-1 h-8 text-xs font-display uppercase tracking-wide gap-1.5 border-cyan-500/40 text-cyan-400 hover:bg-cyan-500/10"
            onClick={() => onViewOnGlobe(battle.targetParcelId)}
          >
            <Globe className="w-3 h-3" />
            View Plot
          </Button>
        )}
        {onWatch && (
          <Button
            variant="outline"
            size="sm"
            className="flex-1 h-8 text-xs font-display uppercase tracking-wide gap-1.5"
            onClick={() => onWatch(battle.id)}
          >
            <Eye className="w-3 h-3" />
            Watch Battle
          </Button>
        )}
      </div>
    </div>
  );
}

function EventItem({ event }: { event: GameEvent }) {
  const icon = (() => {
    switch (event.type) {
      case "mine":
        return <div className="w-2 h-2 rounded-full bg-iron" />;
      case "upgrade":
        return <div className="w-2 h-2 rounded-full bg-fuel" />;
      case "build":
        return <div className="w-2 h-2 rounded-full bg-primary" />;
      case "purchase":
        return <div className="w-2 h-2 rounded-full bg-primary" />;
      case "weapon_hit":
      case "attack":
        return <div className="w-2 h-2 rounded-full bg-destructive" />;
      case "battle_resolved":
        return <CheckCircle2 className="w-3 h-3 text-primary" />;
      case "ai_action":
        return <Bot className="w-3 h-3 text-muted-foreground" />;
      default:
        return <div className="w-2 h-2 rounded-full bg-muted" />;
    }
  })();

  const formatTime = (ts: number) => {
    const date = new Date(ts);
    return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  };

  return (
    <div
      className="flex items-start gap-2.5 py-1.5 border-b border-border/20 last:border-0"
      data-testid={`event-${event.id}`}
    >
      <div className="mt-1.5 shrink-0">{icon}</div>
      <div className="flex-1 min-w-0">
        <p className="text-xs text-foreground leading-tight">{event.description}</p>
        <p className="text-[10px] text-muted-foreground font-mono">{formatTime(event.timestamp)}</p>
      </div>
    </div>
  );
}

export function BattlesPanel({ battles, events, players, onWatchBattle, onViewOnGlobe, playerId, className }: BattlesPanelProps) {
  const warNotices = useWarNotices(playerId);
  // A recent server battle_tick lets us drop a battle whose countdown has elapsed and
  // the server no longer lists as active (resolved) — snappier than the 1.5s flush.
  // Future battles (resolveTs ahead) always show, so a tick race can't hide a new one.
  const tick = useBattleTick();
  const tickFresh = tick !== null && Date.now() - tick.receivedAt < 5000;
  const activeBattles = battles.filter((b) => {
    if (b.status !== "pending") return false;
    if (tickFresh && serverNow() >= b.resolveTs && !tick!.activeIds.has(b.id)) return false;
    return true;
  });
  const recentBattles = battles.filter((b) => b.status === "resolved").slice(0, 10);
  const battleEvents = events
    .filter((e) => ["attack", "battle_resolved"].includes(e.type))
    .slice(0, 20);

  return (
    <div className={cn("flex flex-col h-full", className)} data-testid="battles-panel">
      <div className="p-4 border-b border-border flex items-center gap-2">
        <Swords className="w-5 h-5 text-primary" />
        <h2 className="font-display text-lg font-bold uppercase tracking-wide">Battles</h2>
        {activeBattles.length > 0 && (
          <Badge variant="destructive" className="ml-auto animate-pulse text-[10px]">
            {activeBattles.length} Active
          </Badge>
        )}
      </div>

      <ScrollArea className="flex-1">
        <div className="p-3 space-y-3">
          {activeBattles.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-xs font-display uppercase tracking-wide text-destructive flex items-center gap-1.5">
                <AlertTriangle className="w-3 h-3" /> Active Battles
              </h3>
              {activeBattles.map((b) => (
                <BattleCard key={b.id} battle={b} players={players} onWatch={onWatchBattle} onViewOnGlobe={onViewOnGlobe} />
              ))}
            </div>
          )}

          {recentBattles.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-xs font-display uppercase tracking-wide text-muted-foreground">
                Recent Battles
              </h3>
              {recentBattles.map((b) => (
                <BattleCard key={b.id} battle={b} players={players} onWatch={onWatchBattle} onViewOnGlobe={onViewOnGlobe} />
              ))}
            </div>
          )}

          {warNotices.views.length > 0 && (
            <div className="space-y-2" data-testid="battles-subplot-war">
              <h3 className="text-xs font-display uppercase tracking-wide text-muted-foreground">
                Subplot battles{warNotices.unseen.length > 0 ? ` (${warNotices.unseen.length} new)` : ""}
              </h3>
              <SubplotWarList
                views={warNotices.views.slice(0, 10)}
                onShow={(v) => { void warNotices.acknowledge([v.id]); onViewOnGlobe?.(v.parcelId); }}
                onSeen={(ids) => void warNotices.acknowledge(ids)}
              />
            </div>
          )}

          {battleEvents.length > 0 && (
            <div className="space-y-1">
              <h3 className="text-xs font-display uppercase tracking-wide text-muted-foreground">
                Battle Log
              </h3>
              {battleEvents.map((e) => (
                <EventItem key={e.id} event={e} />
              ))}
            </div>
          )}

          {activeBattles.length === 0 && recentBattles.length === 0 && battleEvents.length === 0 && warNotices.views.length === 0 && (
            <div className="text-center py-12 text-muted-foreground">
              <Swords className="w-12 h-12 mx-auto mb-3 opacity-30" />
              <p className="font-display uppercase tracking-wide text-base">No Battles Yet</p>
              <p className="text-xs mt-1">Attack enemy territory to start a battle</p>
            </div>
          )}
        </div>
      </ScrollArea>
    </div>
  );
}
