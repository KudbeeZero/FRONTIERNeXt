import type { RailTab } from "@/lib/panelNav";
import { ALPHA_MODE } from "@/lib/devSession";

/** Every panel of the game, with the plain name and sentence a new player sees. */
export const RAIL_TABS: readonly { id: RailTab; label: string; help: string }[] = [
  { id: "inventory",   label: "My Land",   help: "Your resources and the plots you own." },
  { id: "battles",     label: "War Room",  help: "Watch fights and see who is attacking." },
  { id: "armory",      label: "Armory",    help: "Unlock, upgrade and equip your weapons." },
  { id: "commander",   label: "Commander", help: "Your commander and their officers." },
  { id: "university",  label: "Academy",   help: "Short lessons on how to play." },
  { id: "trade",       label: "Trade",     help: "Swap resources with other players." },
  { id: "markets",     label: "Bets",      help: "Bet ASCEND on what happens next." },
  { id: "economics",   label: "Token",     help: "Facts and figures about ASCEND." },
  { id: "leaderboard", label: "Rankings",  help: "See who holds the most land." },
  { id: "factions",    label: "Factions",  help: "The four sides and how much they hold." },
  { id: "intel",       label: "Activity",  help: "Recent events, shown on a timeline." },
];

/** The five top-level choices. Each holds one to three of the panels above. */
export const RAIL_GROUPS: readonly { id: string; label: string; help: string; tabs: readonly RailTab[] }[] = [
  { id: "land",      label: "My Land",   help: "What you own and what it has produced.", tabs: ["inventory"] },
  { id: "battle",    label: "War Room",  help: "Fights on the planet, targets and defence.", tabs: ["battles"] },
  { id: "commander", label: "Commander", help: "Your commander, officers, lessons, weapons.", tabs: ["commander", "university", "armory"] },
  // The token page is about the real chain, which the private alpha does not use (LIVE-004).
  ALPHA_MODE
    ? { id: "market", label: "Market",   help: "Trade with others and place bets.",      tabs: ["trade", "markets"] }
    : { id: "market", label: "Market",   help: "Trade, bet and check the token.",        tabs: ["trade", "markets", "economics"] },
  { id: "world",     label: "World",     help: "Who is ahead and what is happening.",    tabs: ["leaderboard", "factions", "intel"] },
];

export function groupOfTab(tab: RailTab) {
  return RAIL_GROUPS.find((g) => g.tabs.includes(tab)) ?? RAIL_GROUPS[0];
}
