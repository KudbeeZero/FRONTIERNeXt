import type { RailTab } from "@/lib/panelNav";

/** The desktop side-panel tabs, in display order. Shared by the panel and Help. */
export const RAIL_TABS: readonly { id: RailTab; label: string; help: string }[] = [
  { id: "battles",     label: "War",       help: "Active battles, world events and AI factions." },
  { id: "armory",      label: "Armory",    help: "Build and tune your weapons." },
  { id: "university",  label: "Academy",   help: "Short how-to-play courses." },
  { id: "commander",   label: "Commander", help: "Mint and manage your commanders." },
  { id: "inventory",   label: "Inventory", help: "Your resources and territories." },
  { id: "leaderboard", label: "Rankings",  help: "See who holds the most land." },
  { id: "trade",       label: "Trade",     help: "Post offers and accept other players' offers." },
  { id: "factions",    label: "Factions",  help: "Faction territory ranking." },
  { id: "markets",     label: "Markets",   help: "Wager ASCEND on game outcomes." },
  { id: "economics",   label: "Economy",   help: "ASCEND token figures." },
  { id: "intel",       label: "Intel",     help: "Timeline and map layers of world signals." },
];
