import { recentBattles } from "@/lib/recentBattles";
import { useState } from "react";
import { navigate } from "wouter/use-browser-location";
import { Swords, Clock, User, Bot, ChevronRight, AlertTriangle, CheckCircle2, TrendingDown, ShieldOff, Eye, Globe } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Progress } from "@/components/ui/progress";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useQuery } from "@tanstack/react-query";
import { cn } from "@/lib/utils";
import { resolveApiUrl } from "@/lib/queryClient";
import { serverNow } from "@/lib/serverClock";
import { MORALE_ATTACK_PENALTY } from "@shared/schema";
import type { Battle, CommanderAvatar, GameEvent, Player } from "@shared/schema";
import { CommanderIdentityMark } from "./commander/CommanderIdentityMark";
import { useWarNotices } from "@/hooks/useWarNotices";
import { SubplotWarList } from "./SubplotWarList";

interface WarRoomPanelProps {
  battles: Battle[];
  events: GameEvent[];
  players: Player[];
  /** Used to name a battle by its plot number. */
  parcels?: readonly { id: string; plotId: number }[];
  onWatchBattle?: (battleId: string) => void;
  onViewOnGlobe?: (parcelId: string) => void;
  onPlotSelect?: (parcelId: string) => void;
  /** Start an attack on a target: selects it AND opens the Commander Battlefront. */
  onAttackTarget?: (parcelId: string) => void;
  equippedCommander?: CommanderAvatar | null;
  /** Signed-in player: scopes the Subplots tab to their own strikes and defences. */
  playerId?: string;
  className?: string;
}

function BattleCard({ battle, players, plotId, onWatch, onViewOnGlobe }: { battle: Battle; players: Player[]; plotId?: number; onWatch?: (id: string) => void; onViewOnGlobe?: (parcelId: string) => void }) {
  const attacker = players.find((p) => p.id === battle.attackerId);
  const defender = players.find((p) => p.id === battle.defenderId);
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
        "p-4 border border-border rounded-md space-y-3",
        battle.status === "pending" ? "bg-destructive/5 border-destructive/30" : "bg-card"
      )}
      data-testid={`battle-card-${battle.id}`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Swords className={cn(
            "w-4 h-4",
            battle.status === "pending" ? "text-destructive animate-pulse" : "text-muted-foreground"
          )} />
          <span className="font-display text-sm uppercase tracking-wide">
            {plotId !== undefined ? `Plot #${plotId}` : "Battle"}
          </span>
        </div>
        <Badge variant={battle.status === "pending" ? "destructive" : "secondary"} className="text-xs shrink-0">
          {battle.status === "pending" ? "IN PROGRESS" : battle.outcome === "attacker_wins" ? "ATTACKER WON" : "DEFENDER WON"}
        </Badge>
      </div>

      <div className="flex items-center justify-between gap-1 text-sm">
        <div className="flex items-center gap-2 min-w-0">
          {attacker?.isAI ? <Bot className="w-3 h-3 text-muted-foreground" /> : <User className="w-3 h-3 text-muted-foreground" />}
          <span className="font-mono truncate">{attacker?.name || "Unknown"}</span>
        </div>
        <ChevronRight className="w-4 h-4 shrink-0 text-muted-foreground" />
        <div className="flex items-center gap-2 min-w-0">
          <span className="font-mono truncate">{defender?.name || "Unclaimed"}</span>
          {defender?.isAI ? <Bot className="w-3 h-3 text-muted-foreground" /> : <User className="w-3 h-3 text-muted-foreground" />}
        </div>
      </div>

      {battle.status === "pending" && (
        <div className="space-y-1">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Resolution in</span>
            <span className="font-mono">{formatTime(remaining)}</span>
          </div>
          <Progress value={progress} className="h-1" />
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs">
        <span className="text-muted-foreground">
          {battle.forcesHidden && battle.status === "pending" ? "Strengths are known once it is decided" : <>Power: <span className="font-mono text-foreground">{Math.round(battle.attackerPower)}</span> vs <span className="font-mono text-foreground">{Math.round(battle.defenderPower)}</span></>}
        </span>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {onViewOnGlobe && (
          <Button
            variant="outline"
            size="sm"
            className="flex-1 min-w-[6.5rem] h-7 text-[10px] font-display uppercase tracking-wide gap-1.5 border-cyan-500/40 text-cyan-400 hover:bg-cyan-500/10"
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
            className="flex-1 min-w-[6.5rem] h-7 text-[10px] font-display uppercase tracking-wide gap-1.5"
            onClick={() => onWatch(battle.id)}
          >
            <Eye className="w-3 h-3" />
            Watch
          </Button>
        )}
      </div>
    </div>
  );
}

function EventItem({ event }: { event: GameEvent }) {
  const getIcon = () => {
    switch (event.type) {
      case "mine": return <div className="w-2 h-2 rounded-full bg-iron" />;
      case "upgrade": return <div className="w-2 h-2 rounded-full bg-fuel" />;
      case "weapon_hit":
      case "attack": return <div className="w-2 h-2 rounded-full bg-destructive" />;
      case "battle_resolved": return <CheckCircle2 className="w-3 h-3 text-success" />;
      case "ai_action": return <Bot className="w-3 h-3 text-muted-foreground" />;
      default: return <div className="w-2 h-2 rounded-full bg-muted" />;
    }
  };

  const formatTime = (ts: number) => {
    const date = new Date(ts);
    return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  };

  return (
    <div className="flex items-start gap-3 py-2 border-b border-border/30 last:border-0" data-testid={`event-item-${event.id}`}>
      <div className="mt-1">{getIcon()}</div>
      <div className="flex-1 min-w-0">
        <p className="text-sm text-foreground" data-testid="text-event-description">{event.description}</p>
        <p className="text-xs text-muted-foreground font-mono" data-testid="text-event-time">{formatTime(event.timestamp)}</p>
      </div>
    </div>
  );
}

export function AIActivityFeed({ players, events }: { players: Player[]; events: GameEvent[] }) {
  const aiPlayers = players.filter((p) => p.isAI);
  const aiEvents = events.filter((e) => e.type === "ai_action").slice(0, 10);
  const now = serverNow();

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2">
        {aiPlayers.slice(0, 4).map((ai) => {
          const moraleDebuffed = ai.moraleDebuffUntil && now < ai.moraleDebuffUntil;
          const inCooldown = ai.attackCooldownUntil && now < ai.attackCooldownUntil;
          const consecutiveLosses = ai.consecutiveLosses ?? 0;
          const cooldownSecs = inCooldown
            ? Math.ceil((ai.attackCooldownUntil! - now) / 1000)
            : 0;

          return (
            <div
              key={ai.id}
              className={cn(
                "p-3 border rounded-md",
                moraleDebuffed ? "border-destructive/40 bg-destructive/5" : "border-border"
              )}
              data-testid={`ai-player-${ai.id}`}
            >
              <div className="flex items-center gap-2 mb-2">
                <Bot className={cn("w-4 h-4", moraleDebuffed ? "text-destructive" : "text-muted-foreground")} />
                <span className="font-display text-sm uppercase tracking-wide truncate">{ai.name}</span>
              </div>
              <Badge variant="outline" className="text-xs capitalize">
                {ai.aiBehavior || "adaptive"}
              </Badge>
              <div className="mt-2 text-xs text-muted-foreground space-y-1">
                <div>
                  <span className="font-mono">{ai.ownedParcels.length}</span> territories
                </div>
                {consecutiveLosses > 0 && (
                  <div className="flex items-center gap-1 text-destructive">
                    <TrendingDown className="w-3 h-3" />
                    <span>{consecutiveLosses} consecutive loss{consecutiveLosses !== 1 ? "es" : ""}</span>
                  </div>
                )}
                {moraleDebuffed && (
                  <div className="flex items-center gap-1 text-destructive">
                    <ShieldOff className="w-3 h-3" />
                    <span>Morale debuff (-{Math.round(MORALE_ATTACK_PENALTY * 100)}% ATK)</span>
                  </div>
                )}
                {inCooldown && (
                  <div className="flex items-center gap-1 text-yellow-500">
                    <Clock className="w-3 h-3" />
                    <span>Attack locked {cooldownSecs}s</span>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {aiEvents.length > 0 && (
        <div className="space-y-1">
          <p className="text-xs text-muted-foreground uppercase font-display tracking-wide">Recent AI Activity</p>
          {aiEvents.map((event) => (
            <EventItem key={event.id} event={event} />
          ))}
        </div>
      )}
    </div>
  );
}

const BIOMES = [
  "all", "forest", "desert", "mountain", "plains",
  "water", "tundra", "volcanic", "swamp",
];

/** Plots that can be attacked now. Each has a way to see it on the planet and a way to plan the attack. */
export function AttackTargets({ players, playerId, onViewOnGlobe, onAttack }: { players: Player[]; /** Whose list it is: their own land is not a target. */ playerId?: string; onViewOnGlobe?: (parcelId: string) => void; onAttack?: (parcelId: string) => void }) {
  const [biomeFilter, setBiomeFilter] = useState<string>("all");

  const { data: targetsData, isLoading: targetsLoading, isError: targetsFailed, refetch } = useQuery<{
    parcels: Array<{
      id: string;
      plotId: number;
      biome: string;
      ownerId: string | null;
      defenseLevel: number;
      lat: number;
      lng: number;
      ironStored: number;
      fuelStored: number;
      crystalStored: number;
    }>;
  }>({
    queryKey: ["attackable-parcels", biomeFilter],
    queryFn: async () => {
      const url =
        biomeFilter === "all"
          ? "/api/parcels/attackable"
          : `/api/parcels/attackable?biome=${biomeFilter}`;
      const res = await fetch(resolveApiUrl(url));
      if (!res.ok) throw new Error("Failed to fetch targets");
      return res.json();
    },
    refetchInterval: 30_000,
    staleTime: 15_000,
  });

  const targets = targetsData?.parcels?.filter((p) => !playerId || p.ownerId !== playerId) ?? [];

  return (
    <>
          <div className="p-2 border-b border-border">
            <Select value={biomeFilter} onValueChange={setBiomeFilter}>
              <SelectTrigger className="h-7 text-xs">
                <SelectValue placeholder="Filter by biome" />
              </SelectTrigger>
              <SelectContent>
                {BIOMES.map((b) => (
                  <SelectItem key={b} value={b} className="text-xs capitalize">
                    {b === "all" ? "All Biomes" : b.charAt(0).toUpperCase() + b.slice(1)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <ScrollArea className="h-[calc(100%-2.5rem)]">
            {targetsLoading ? (
              <div className="p-4 text-xs text-muted-foreground text-center">
                Scanning for targets…
              </div>
            ) : targetsFailed ? (
              <p role="alert" className="p-4 text-center text-xs text-rose-200">Targets could not be loaded. <button type="button" className="font-semibold underline" onClick={() => void refetch()}>Try again</button></p>
            ) : targets.length === 0 ? (
              <div className="p-4 text-xs text-muted-foreground text-center">
                No attackable parcels found.
              </div>
            ) : (
              <div className="divide-y divide-border">
                {targets.map((parcel) => {
                  const totalResources = Math.floor(
                    parcel.ironStored + parcel.fuelStored + parcel.crystalStored
                  );
                  const owner = players.find((p) => p.id === parcel.ownerId);
                  return (
                    <div
                      key={parcel.id}
                      className="flex items-center justify-between px-3 py-2 hover:bg-muted/40 transition-colors"
                    >
                      <div className="flex flex-col gap-0.5 min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[10px] font-mono text-muted-foreground">
                            #{parcel.plotId}
                          </span>
                          <Badge variant="outline" className="text-[9px] px-1 py-0 h-4 capitalize">
                            {parcel.biome}
                          </Badge>
                          </div>
                        <p className="truncate text-xs text-foreground/80">{owner?.name ?? owner?.id?.slice(0, 8) ?? "Unknown"}</p>
                        <p className="text-xs text-muted-foreground">
                          Defence {parcel.defenseLevel}
                          {totalResources > 0 && <span className="text-amber-300"> · holds&nbsp;{totalResources}</span>}
                        </p>
                      </div>
                      <div className="flex gap-1 shrink-0 ml-2">
                        {onViewOnGlobe && (
                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-7 px-2 text-[10px]"
                            aria-label={`Show plot #${parcel.plotId} on the planet`}
                            onClick={() => onViewOnGlobe(parcel.id)}
                          >
                            <Globe className="h-3 w-3" />
                          </Button>
                        )}
                        {onAttack && (
                          <Button
                            size="sm"
                            variant="destructive"
                            className="h-6 px-2 text-[10px]"
                            onClick={() => onAttack(parcel.id)}
                          >
                            <Swords className="h-3 w-3 mr-1" />
                            Attack
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </ScrollArea>
    </>
  );
}

export function WarRoomPanel({ battles, events, players, parcels, onWatchBattle, onViewOnGlobe, onPlotSelect, onAttackTarget, equippedCommander, playerId, className }: WarRoomPanelProps) {
  const warNotices = useWarNotices(playerId);
  const activeBattles = battles.filter((b) => b.status === "pending");
  const recent = recentBattles(battles, 5);
  const recentEvents = events.slice(0, 15);

  return (
    <div className={cn(
      "backdrop-blur-md bg-card/80 border border-card-border rounded-md overflow-hidden flex flex-col",
      className
    )} data-testid="panel-war-room">
      <div className="p-4 border-b border-border">
        <div className="flex items-center gap-2">
          <Swords className="w-5 h-5 text-primary" />
          <h2 className="font-display text-lg font-bold uppercase tracking-wide">War Room</h2>
          {activeBattles.length > 0 && (
            <Badge variant="destructive" className="ml-auto animate-pulse">
              {activeBattles.length} Active
            </Badge>
          )}
        </div>
        {/* The plot selected in the game is already in the planner draft (GameLayout), so it opens there. */}
        <a
          href="/battle-planner"
          onClick={(e) => { if (e.ctrlKey || e.metaKey || e.shiftKey) return; e.preventDefault(); navigate("/battle-planner"); }}
          className="hidden mt-3 h-10 items-center justify-center gap-2 rounded-md bg-destructive font-display text-sm uppercase tracking-[0.2em] text-destructive-foreground hover:bg-destructive/85 lg:flex"
          data-testid="warroom-open-battlefront"
        >
          <Swords className="h-4 w-4" />Open Battlefront
        </a>
        {equippedCommander && (
          <div className="mt-3 max-w-sm rounded-lg border border-cyan-300/15 bg-cyan-300/[.035] px-2.5 py-2">
            <CommanderIdentityMark commander={equippedCommander} equipped />
          </div>
        )}
      </div>

      <Tabs defaultValue="battles" className="flex-1 min-h-0 flex flex-col">
        <TabsList className="w-full justify-start flex-wrap rounded-none border-b border-border p-0 h-auto bg-transparent">
          <TabsTrigger
            value="battles"
            className="shrink-0 px-3 font-display uppercase tracking-wide text-xs rounded-none border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:bg-transparent py-3"
          >
            Battles
          </TabsTrigger>
          <TabsTrigger
            value="events"
            className="shrink-0 px-3 font-display uppercase tracking-wide text-xs rounded-none border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:bg-transparent py-3"
          >
            Events
          </TabsTrigger>
          <TabsTrigger
            value="subplots"
            data-testid="warroom-tab-subplots"
            className="shrink-0 px-3 font-display uppercase tracking-wide text-xs rounded-none border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:bg-transparent py-3"
          >
            Subplots{warNotices.unseen.length > 0 ? ` (${warNotices.unseen.length})` : ""}
          </TabsTrigger>
          <TabsTrigger
            value="ai"
            className="shrink-0 px-3 font-display uppercase tracking-wide text-xs rounded-none border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:bg-transparent py-3"
          >
            AI Factions
          </TabsTrigger>
          <TabsTrigger
            value="targets"
            className="shrink-0 px-3 font-display uppercase tracking-wide text-xs rounded-none border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:bg-transparent py-3"
          >
            Targets
          </TabsTrigger>
        </TabsList>

        <TabsContent value="battles" className="flex-1 min-h-0 m-0 p-0">
          <ScrollArea className="h-full">
            <div className="p-4 space-y-3">
              {activeBattles.length === 0 && recent.length === 0 ? (
                <div className="text-center py-8 text-muted-foreground">
                  <AlertTriangle className="w-8 h-8 mx-auto mb-2 opacity-50" />
                  <p className="font-display uppercase tracking-wide">No Active Battles</p>
                </div>
              ) : (
                <>
                  {activeBattles.map((battle) => (
                    <BattleCard key={battle.id} battle={battle} players={players} plotId={parcels?.find((p) => p.id === battle.targetParcelId)?.plotId} onWatch={onWatchBattle} onViewOnGlobe={onViewOnGlobe} />
                  ))}
                  {recent.length > 0 && (
                    <>
                      <p className="text-xs text-muted-foreground uppercase font-display tracking-wide pt-2">Recent</p>
                      {recent.map((battle) => (
                        <BattleCard key={battle.id} battle={battle} players={players} plotId={parcels?.find((p) => p.id === battle.targetParcelId)?.plotId} onWatch={onWatchBattle} onViewOnGlobe={onViewOnGlobe} />
                      ))}
                    </>
                  )}
                </>
              )}
            </div>
          </ScrollArea>
        </TabsContent>

        <TabsContent value="events" className="flex-1 min-h-0 m-0 p-0">
          <ScrollArea className="h-full">
            <div className="p-4">
              {recentEvents.length === 0 ? (
                <div className="text-center py-8 text-muted-foreground">
                  <Clock className="w-8 h-8 mx-auto mb-2 opacity-50" />
                  <p className="font-display uppercase tracking-wide">No Events Yet</p>
                </div>
              ) : (
                recentEvents.map((event) => (
                  <EventItem key={event.id} event={event} />
                ))
              )}
            </div>
          </ScrollArea>
        </TabsContent>

        <TabsContent value="subplots" className="flex-1 min-h-0 m-0 p-0">
          <ScrollArea className="h-full">
            <div className="p-4">
              <SubplotWarList
                views={warNotices.views}
                onShow={(v) => { void warNotices.acknowledge([v.id]); onViewOnGlobe?.(v.parcelId); onPlotSelect?.(v.parcelId); }}
                onSeen={(ids) => void warNotices.acknowledge(ids)}
              />
            </div>
          </ScrollArea>
        </TabsContent>

        <TabsContent value="ai" className="flex-1 min-h-0 m-0 p-0">
          <ScrollArea className="h-full">
            <div className="p-4">
              <AIActivityFeed players={players} events={events} />
            </div>
          </ScrollArea>
        </TabsContent>

        <TabsContent value="targets" className="mt-0 flex flex-col flex-1 min-h-0">
          <AttackTargets players={players} playerId={playerId} onViewOnGlobe={onViewOnGlobe} onAttack={onAttackTarget ?? onPlotSelect} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
