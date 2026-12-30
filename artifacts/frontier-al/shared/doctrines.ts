/**
 * The five Commander doctrines as a player reads them. One source for the naming introduction and the
 * Commander panel. Strengths and trade-offs come from the same trait leanings the server uses; nothing here
 * is a bonus. A doctrine sets a Commander's portrait, voice and trait profile and changes no game number.
 */
import { ARCHETYPES, ARCHETYPE_BIASES, ARCHETYPE_SPECIALIZATIONS, TRAIT_ORDER, type Archetype, type Trait } from "./commanderGenesisCatalog";

export const TRAIT_NAMES: Readonly<Record<Trait, string>> = {
  INT: "Strategic Insight", LDR: "Leadership", AGG: "Aggression", LOY: "Loyalty", ADP: "Adaptability",
  ENG: "Engineering", LOG: "Logistics", DIP: "Diplomacy", TAC: "Tactics", RES: "Resilience",
};

export interface Doctrine {
  id: Archetype;
  name: string;
  specialization: string;
  focus: string;
  accent: string;
  mark: string;
  /** One plain sentence: who this Commander is. */
  summary: string;
  /** The kind of player who tends to enjoy it. A suggestion, not a rule. */
  suits: string;
  /** What the Commander says at the head of a briefing (server: commander/genesisVoice.ts). */
  voice: string;
}

const TEXT: Record<Archetype, Omit<Doctrine, "id" | "specialization">> = {
  sentinel: {
    name: "Sentinel", focus: "Command · loyalty · tactics", accent: "#64b5ff", mark: "I",
    summary: "A steady guardian who thinks first about what you already hold.",
    suits: "You like to build up safely and lose nothing.",
    voice: "Protect the confirmed line.",
  },
  phantom: {
    name: "Phantom", focus: "Intelligence · adaptation · tactics", accent: "#bd8aff", mark: "II",
    summary: "A scout who studies the map before making a move.",
    suits: "You like to look, plan and change your mind.",
    voice: "Verify the signal before committing.",
  },
  reaper: {
    name: "Reaper", focus: "Offense · tactics · resolve", accent: "#ff876c", mark: "III",
    summary: "A bold leader who looks for the opening and takes it.",
    suits: "You are here for battles.",
    voice: "Commit only to a confirmed opening.",
  },
  architect: {
    name: "Architect", focus: "Engineering · logistics · insight", accent: "#66dfc5", mark: "IV",
    summary: "A builder who sees every plot as a system to improve.",
    suits: "You like bases, production and long plans.",
    voice: "Secure the systems behind the next move.",
  },
  diplomat: {
    name: "Diplomat", focus: "Diplomacy · leadership · loyalty", accent: "#e7c777", mark: "V",
    summary: "A negotiator who values allies and open options.",
    suits: "You like trading, factions and other players.",
    voice: "Preserve options and align allies.",
  },
};

export const DOCTRINES: Readonly<Record<Archetype, Doctrine>> = Object.fromEntries(
  ARCHETYPES.map((id) => [id, { id, specialization: ARCHETYPE_SPECIALIZATIONS[id], ...TEXT[id] }]),
) as Record<Archetype, Doctrine>;

export interface TraitLeaning { trait: Trait; name: string; amount: number }

/** The traits a doctrine leans towards and away from most, strongest first. */
export function doctrineLeanings(id: Archetype, count = 3): { strong: TraitLeaning[]; weak: TraitLeaning[] } {
  const all = TRAIT_ORDER.map((trait, i) => ({ trait, name: TRAIT_NAMES[trait], amount: ARCHETYPE_BIASES[id][i] }));
  return {
    strong: all.filter((t) => t.amount > 0).sort((a, b) => b.amount - a.amount).slice(0, count),
    weak: all.filter((t) => t.amount < 0).sort((a, b) => a.amount - b.amount).slice(0, count),
  };
}

/** What a doctrine does today, in full. Shown wherever one can be chosen. */
export const DOCTRINE_EFFECT = "Sets your Commander's portrait, how they speak in briefings and their trait profile. It gives no bonus or penalty in battle, building or trade.";
export const DOCTRINE_PERMANENT = "Chosen once and permanent. You can rename your Commander later, but not change their doctrine.";
