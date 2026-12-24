/**
 * Quick Command: the six things a returning player can do in two minutes, built only from the Commander's welcome
 * briefing (recorded game state) and the Commander's recorded memories. Pure: no clock reads beyond `now`, no
 * randomness, nothing invented. Each tile names an existing game action; the client runs it through the same
 * handler as the Tactical Terminal.
 */
import { formatAway, type CommanderMemory, type WelcomeAction, type WelcomeBriefing } from "./commanderMemory";

export const QUICK_TILE_ORDER = ["collect", "threats", "construction", "territory", "battle", "history"] as const;
export type QuickTileId = (typeof QUICK_TILE_ORDER)[number];

export type QuickTarget =
  | { kind: "action"; action: WelcomeAction }
  /** Open the Commander terminal, where targets are chosen and attacks planned. */
  | { kind: "open_commander" }
  /** Show `lines` in place. */
  | { kind: "expand" }
  | { kind: "none" };

export interface QuickTile {
  id: QuickTileId;
  title: string;
  summary: string;
  count: number;
  /** alert: act now · ready: something to do · info: worth a look · idle: nothing here. */
  urgency: "alert" | "ready" | "info" | "idle";
  target: QuickTarget;
  lines: string[];
}

const plot = (plotId: number | null | undefined) => (plotId == null ? "your territory" : `Plot #${plotId}`);
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
export const HISTORY_LINES = 5;

export function buildQuickCommand(
  briefing: WelcomeBriefing,
  memories: Pick<CommanderMemory, "title" | "occurredAt" | "kind">[],
  now: number,
): QuickTile[] {
  const { collect, threats, completed, attackers } = briefing;
  const land = briefing.territories ?? { count: 0, constructing: 0, firstParcelId: null };

  const collectTile: QuickTile = collect
    ? {
        id: "collect", title: "Collect resources", count: collect.total, urgency: "ready", lines: [],
        summary: `${collect.summary} waiting`,
        target: collect.parcelId
          ? { kind: "action", action: { kind: "collect", parcelId: collect.parcelId, label: `Collect ${plot(collect.plotId)}` } }
          : { kind: "none" },
      }
    : { id: "collect", title: "Collect resources", count: 0, urgency: "idle", summary: "Nothing waiting", target: { kind: "none" }, lines: [] };

  const first = threats[0];
  const attacksSince = attackers.reduce((n, a) => n + a.attacks, 0);
  const threatTile: QuickTile = first
    ? {
        id: "threats", title: "Incoming threats", count: threats.length, urgency: "alert",
        summary: `${first.opponent} is attacking ${plot(first.plotId)}${threats.length > 1 ? ` (+${threats.length - 1} more)` : ""}`,
        target: { kind: "action", action: { kind: "view_defenses", parcelId: first.parcelId, label: `Defend ${plot(first.plotId)}` } },
        lines: threats.map((t) => `${t.opponent} is attacking ${plot(t.plotId)}`),
      }
    : attacksSince > 0
      ? {
          id: "threats", title: "Incoming threats", count: 0, urgency: "info", target: { kind: "none" }, lines: [],
          summary: `No attack running. ${attackers.length === 1
            ? `${attackers[0].opponent} attacked ${plural(attackers[0].attacks, "time", "times")}`
            : `${plural(attacksSince, "attack", "attacks")} from ${attackers.length} opponents`} while you were away`,
        }
      : { id: "threats", title: "Incoming threats", count: 0, urgency: "idle", summary: "No incoming attacks", target: { kind: "none" }, lines: [] };

  const building = land.constructing > 0 ? ` · ${land.constructing} still building` : "";
  // Finished since the last report wins. After the visit clock moves, the Commander's record of what was built is
  // shown instead, as record (no times implied), so the tile is not empty for a player who already read the report.
  const builtBefore = [...memories].filter((m) => m.kind === "construction").sort((a, b) => b.occurredAt - a.occurredAt).slice(0, HISTORY_LINES);
  const constructionTile: QuickTile = completed.length > 0
    ? { id: "construction", title: "Completed construction", count: completed.length, lines: completed, urgency: "info", summary: `${completed.length} finished${building}`, target: { kind: "expand" } }
    : builtBefore.length > 0
      ? {
          id: "construction", title: "Completed construction", count: 0, urgency: "idle", target: { kind: "expand" },
          summary: `Nothing new since your last report · ${plural(memories.filter((m) => m.kind === "construction").length, "build", "builds")} on record${building}`,
          lines: builtBefore.map((m) => m.title),
        }
      : { id: "construction", title: "Completed construction", count: 0, urgency: "idle", lines: [], summary: land.constructing > 0 ? `Nothing finished${building}` : "Nothing finished", target: { kind: "none" } };

  const claim = briefing.actions.find((a) => a.kind === "claim_starter");
  const territoryTile: QuickTile = land.count > 0 && land.firstParcelId
    ? {
        id: "territory", title: "Manage territory", count: land.count, urgency: "idle", lines: [],
        summary: `${plural(land.count, "territory", "territories")}${building}`,
        target: { kind: "action", action: { kind: "open_base", parcelId: land.firstParcelId, label: "Open your base" } },
      }
    : {
        id: "territory", title: "Manage territory", count: 0, lines: [], urgency: claim ? "ready" : "idle",
        summary: claim ? "No territory yet. Your first plot is free" : "No territory yet",
        target: claim ? { kind: "action", action: claim } : { kind: "none" },
      };

  const battleTile: QuickTile = {
    id: "battle", title: "Prepare a battle", count: briefing.officerReports.length, urgency: "ready",
    lines: briefing.officerReports,
    summary: briefing.officerReports[0] ?? "Choose a target with your Commander",
    target: { kind: "open_commander" },
  };

  // The objective is a plan that changes, not something that happened.
  const happenedBefore = memories.filter((m) => m.kind !== "objective");
  const recent = [...happenedBefore].sort((a, b) => b.occurredAt - a.occurredAt).slice(0, HISTORY_LINES);
  const historyTile: QuickTile = recent.length
    ? {
        id: "history", title: "Recent history", count: happenedBefore.length, urgency: "info", target: { kind: "expand" },
        summary: recent[0].title,
        lines: recent.map((m) => `${m.title} · ${formatAway(Math.max(0, now - m.occurredAt))} ago`),
      }
    : { id: "history", title: "Recent history", count: 0, urgency: "idle", summary: "No history yet", target: { kind: "none" }, lines: [] };

  return [collectTile, threatTile, constructionTile, territoryTile, battleTile, historyTile];
}
