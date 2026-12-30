/** The factions' own marks, drawn here from the shapes their settlements are built in (lib/living/settlement.ts). */
import { cn } from "@/lib/utils";

const DRAW: Record<string, { colour: string; d: string[] }> = {
  "NEXUS-7": { colour: "#4fc3f7", d: ["M24 4 41 14v20L24 44 7 34V14z", "M24 13 33.5 18.5v11L24 35l-9.500-5.500v-11z", "M24 4v9M24 35v9M7 14l7.500 4.500M33.500 29.500 41 34"] },
  KRONOS: { colour: "#a78bfa", d: ["M8 5h32v7L28 24l12 12v7H8v-7l12-12L8 12z", "M15 38h18M18 10h12"] },
  VANGUARD: { colour: "#f472b6", d: ["M24 4 43 30l-6 5L24 18 11 35l-6-5z", "M24 25 34 39l-4 4-6-9-6 9-4-4z"] },
  SPECTRE: { colour: "#34d399", d: ["M24 3 29 22 24 45 19 22z", "M11 12l4 13-3 14-5-14zM37 12l-4 13 3 14 5-14z"] },
};
export const factionColour = (faction: string | null | undefined): string => DRAW[faction ?? ""]?.colour ?? "#8fd3e8";
export function FactionMark({ faction, className }: { faction: string | null | undefined; className?: string }) {
  const m = DRAW[faction ?? ""]; if (!m) return null;
  return <svg viewBox="0 0 48 48" aria-hidden className={cn("h-10 w-10", className)} fill="none" stroke={m.colour} strokeWidth="2.4" strokeLinejoin="round" strokeLinecap="round">{m.d.map((d, i) => <path key={d} d={d} fill={i ? "none" : `${m.colour}22`} />)}</svg>;
}
