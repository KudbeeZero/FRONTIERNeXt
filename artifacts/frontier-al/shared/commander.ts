/**
 * The commander that speaks through the Tactical AI Terminal: who it is, what it
 * may offer to do, and the contract any reasoning engine has to meet.
 */
import type { BuildingType, TerritoryOverview, Terrain } from "./territory";
import type { CommanderTier } from "./schema";
import type { Archetype } from "./commanderGenesis";

export interface EquippedCommanderIdentity {
  id: string;
  name: string;
  tier: CommanderTier;
  archetype: Archetype | null;
  specialization: string | null;
  /** "officer" = an equipped Officer NFT; "personal" = the free personal Commander (tier is then the baseline, not a purchase). */
  kind?: "officer" | "personal";
}

export interface CommanderPersona {
  faction: string | null;
  name: string;
  title: string;
  /** Image path, or null for the neutral monogram. */
  portrait: string | null;
  accent: string;
  greeting: string;
  ack: string;
  /** Said when nothing is attacking. */
  allClear: string;
  /** Said when something is. */
  alarm: string;
  /** The player's equipped legacy Commander and optional private Genesis doctrine. */
  equippedCommander?: EquippedCommanderIdentity | null;
}

const PERSONAS: Record<string, Omit<CommanderPersona, "faction" | "portrait">> = {
  "NEXUS-7": { name: "ORACLE", title: "Systems Intelligence", accent: "#22d3ee", greeting: "Link stable. Models are current.", ack: "Analysis complete.", allClear: "No hostile process is running against you.", alarm: "Intrusion in progress. Probability of loss rises with delay." },
  KRONOS: { name: "MARSHAL KESTREL", title: "Field Marshal", accent: "#f87171", greeting: "Commander on deck. Here is the ground truth.", ack: "Understood, Commander.", allClear: "Perimeter holds. Use the quiet.", alarm: "Contact! All eyes on the line." },
  VANGUARD: { name: "CAPTAIN ROOK", title: "Strike Captain", accent: "#fbbf24", greeting: "Back at it, boss. Let's move.", ack: "On it.", allClear: "All quiet. Good time to grow.", alarm: "We've got company, boss!" },
  SPECTRE: { name: "VEIL", title: "Intelligence Broker", accent: "#c084fc", greeting: "You're here. I have been counting.", ack: "Noted.", allClear: "Nothing moves against you. For now.", alarm: "Someone has made their move." },
};

const UNALIGNED = { name: "DUTY OFFICER", title: "Command Staff", accent: "#22d3ee", greeting: "Command staff online.", ack: "Copy.", allClear: "No attacks reported.", alarm: "Incoming attack." };

export function personaFor(faction: string | null | undefined): CommanderPersona {
  const known = faction && PERSONAS[faction] ? faction : null;
  return {
    faction: known,
    portrait: known ? `/faction/images/${known}.png` : null,
    ...(known ? PERSONAS[known] : UNALIGNED),
  };
}

/** What the player wants to grow. Chosen by them; the commander learns nothing on its own. */
export const FOCUSES = ["balanced", "production", "storage", "research"] as const;
export type Focus = (typeof FOCUSES)[number];

/** Something the player can do with one click. Nothing runs without that click. */
export type CommanderAction =
  | { kind: "claim_starter"; parcelId: string | null; label: string }
  | { kind: "build"; parcelId: string; building: BuildingType; level: number; label: string }
  | { kind: "collect"; parcelId: string; label: string }
  | { kind: "open_base"; parcelId: string; label: string }
  | { kind: "focus"; parcelId: string; label: string }
  | { kind: "plan_attack"; parcelId: string; label: string }
  | { kind: "set_focus"; focus: Focus; label: string }
  | { kind: "view_defenses"; parcelId: string; label: string }
  | { kind: "review_resources"; label: string }
  | { kind: "ask"; text: string; label: string };

export interface SelectedPlotIntel {
  parcelId: string;
  plotId: number;
  terrain: Terrain;
  owner: "you" | "unclaimed" | "other";
  ownerName: string | null;
  defenseLevel: number;
  influence: number;
  priceAlgo: number | null;
  underAttack: boolean;
}

export interface NeighborIntel {
  parcelId: string;
  plotId: number;
  ownerName: string;
  nearPlotId: number;
  degrees: number;
}

export interface BattleIntel {
  plotId: number | null;
  parcelId: string;
  opponent: string;
  role: "attacker" | "defender";
  resolveTs: number;
  /** null while the battle is still running. */
  won: boolean | null;
}

export interface CommanderContext {
  now: number;
  playerName: string;
  faction: string | null;
  overview: TerritoryOverview;
  selected: SelectedPlotIntel | null;
  neighbors: NeighborIntel[];
  battles: BattleIntel[];
  /** Time since the terminal was last used, or null on first contact. */
  awayMs: number | null;
  /** Constructions that finished since then. */
  completed: string[];
  starterEnabled: boolean;
  /** This player's recorded game events, newest first. */
  events: { ts: number; text: string }[];
  focus: Focus;
}

export interface CommanderReply {
  intent: string;
  lines: string[];
  actions: CommanderAction[];
}

/**
 * A reasoning engine. The rule-based engine is the only one today; an LLM, voice
 * or memory-backed provider implements the same two calls and receives the same
 * facts, so it cannot see anything the rules could not.
 */
export interface CommanderProvider {
  id: string;
  respond(context: CommanderContext, input: string): Promise<CommanderReply> | CommanderReply;
  briefing(context: CommanderContext): Promise<CommanderReply> | CommanderReply;
}

export interface CommanderMessage {
  id: string;
  ts: number;
  role: "player" | "commander" | "briefing";
  lines: string[];
  actions: CommanderAction[];
}

export interface TerminalPrefs {
  typing: boolean;
  sound: boolean;
  focus: Focus;
}

export interface CommanderSession {
  persona: CommanderPersona;
  history: CommanderMessage[];
  status: "clear" | "contact" | "under_attack";
  prefs: TerminalPrefs;
}
