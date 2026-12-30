import { useInPlace } from "./destination/inPlace";
import { Trophy, User, Bot, Shield, Pickaxe, Swords } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { cn } from "@/lib/utils";
import type { LeaderboardEntry } from "@shared/schema";
import { TopCommandersLeaderboard } from "./TopCommandersLeaderboard";

interface LeaderboardPanelProps {
  entries: LeaderboardEntry[];
  currentPlayerId: string | null;
  className?: string;
}

function LeaderboardRow({ entry, rank, isSelf }: { entry: LeaderboardEntry; rank: number; isSelf: boolean }) {
  const truncAddr = entry.address.length > 12 ? entry.address.slice(0, 6) + "..." + entry.address.slice(-4) : entry.address;

  return (
    <div
      className={cn(
        "flex items-center gap-3 p-4 border-b border-border/30 last:border-0",
        isSelf && "bg-primary/5"
      )}
      data-testid={`leaderboard-row-${entry.playerId}`}
    >
      <div className={cn(
        "w-8 h-8 rounded-md flex items-center justify-center font-mono text-sm font-bold shrink-0",
        rank === 1 ? "bg-yellow-500/20 text-yellow-500" :
        rank === 2 ? "bg-gray-400/20 text-gray-400" :
        rank === 3 ? "bg-amber-700/20 text-amber-700" :
        "bg-muted text-muted-foreground"
      )}>
        #{rank}
      </div>

      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2">
          {entry.isAI ? <Bot className="w-3.5 h-3.5 text-muted-foreground shrink-0" /> : <User className="w-3.5 h-3.5 text-muted-foreground shrink-0" />}
          <span className="font-display text-sm font-bold uppercase tracking-wide truncate" data-testid={`text-player-name-${entry.playerId}`}>
            {entry.name}
          </span>
          {isSelf && <Badge variant="outline" className="text-[9px] text-primary border-primary/30">YOU</Badge>}
        </div>
        <span className="text-[10px] text-muted-foreground font-mono">{entry.isAI ? "AI faction" : truncAddr}</span>
        <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1">
        <div className="text-center">
          <div className="flex items-center gap-1">
            <Shield className="w-3 h-3 text-primary" />
            <span className="font-mono text-xs font-bold">{entry.territories}</span>
          </div>
          <span className="text-[9px] text-muted-foreground">Land</span>
        </div>
        <div className="text-center">
          <div className="flex items-center gap-1">
            <Pickaxe className="w-3 h-3 text-iron" />
            <span className="font-mono text-xs font-bold">{entry.totalIronMined}</span>
          </div>
          <span className="text-[9px] text-muted-foreground">Mined</span>
        </div>
        <div className="text-center">
          <div className="flex items-center gap-1">
            <Swords className="w-3 h-3 text-destructive" />
            <span className="font-mono text-xs">{entry.attacksWon}/{entry.attacksWon + entry.attacksLost}</span>
          </div>
          <span className="text-[9px] text-muted-foreground">Won/Fought</span>
        </div>
        </div>
      </div>
    </div>
  );
}

/** The same standings as a table, where there is room for one. */
function LeaderboardTable({ entries, currentPlayerId }: Pick<LeaderboardPanelProps, "entries" | "currentPlayerId">) {
  return (
    <table className="mx-auto w-full max-w-5xl text-left text-sm">
      <thead className="text-xs text-white/70"><tr>{["Place", "Player", "Land", "Iron mined", "Battles won"].map((h, i) => <th key={h} scope="col" className={cn("px-4 py-3 font-medium max-sm:px-2", i > 1 && "text-right", i === 3 && "max-sm:hidden")}>{h}</th>)}</tr></thead>
      <tbody>
        {entries.map((e, i) => (
          <tr key={e.playerId} data-testid={`leaderboard-row-${e.playerId}`} className={cn("border-t border-white/10", e.playerId === currentPlayerId && "bg-[color:var(--dest)]/15")}>
            <td className={cn("px-4 py-3 font-display text-lg font-bold tabular-nums max-sm:px-2", i === 0 ? "text-amber-200" : i < 3 ? "text-white" : "text-white/65")}>{i + 1}</td>
            <th scope="row" className="px-4 py-3 font-semibold max-sm:px-2"><span data-testid={`text-player-name-${e.playerId}`}>{e.name}</span>{e.playerId === currentPlayerId && <span className="ml-2 rounded bg-[color:var(--dest)] px-1.5 py-0.5 text-xs text-slate-950">You</span>}{e.isAI && <span className="ml-2 text-xs font-normal text-white/65">AI faction</span>}</th>
            <td className="px-4 py-3 text-right tabular-nums max-sm:px-2">{e.territories.toLocaleString()}</td>
            <td className="px-4 py-3 text-right tabular-nums max-sm:hidden">{Math.floor(e.totalIronMined).toLocaleString()}</td>
            <td className="px-4 py-3 text-right tabular-nums max-sm:px-2">{e.attacksWon} of {e.attacksWon + e.attacksLost}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function LeaderboardPanel({ entries, currentPlayerId, className }: LeaderboardPanelProps) {
  const inPlace = useInPlace();
  if (inPlace) return <div className="flex-1 overflow-y-auto p-3 text-white lg:p-5" data-testid="leaderboard-panel"><LeaderboardTable entries={entries} currentPlayerId={currentPlayerId} /><div className="mx-auto max-w-5xl"><TopCommandersLeaderboard /></div></div>;
  return (
    <div className={cn("flex flex-col h-full", className)} data-testid="leaderboard-panel">
      <div className="p-4 border-b border-border flex items-center gap-2">
        <Trophy className="w-5 h-5 text-primary" />
        <h2 className="font-display text-lg font-bold uppercase tracking-wide">Leaderboard</h2>
        <Badge variant="secondary" className="ml-auto text-[10px] font-mono">{entries.length} players</Badge>
      </div>

      <ScrollArea className="flex-1">
        <div>
          {entries.map((entry, i) => (
            <LeaderboardRow
              key={entry.playerId}
              entry={entry}
              rank={i + 1}
              isSelf={entry.playerId === currentPlayerId}
            />
          ))}
          {/* Global top-killers board (GET /api/commanders/leaderboard) — self-hides when empty. */}
          <TopCommandersLeaderboard />
        </div>
      </ScrollArea>
    </div>
  );
}
