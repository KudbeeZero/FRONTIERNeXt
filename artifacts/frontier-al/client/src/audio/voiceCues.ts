/** Which spoken line belongs to what the game has just shown. Pure; the words are in script/voices/script.txt. */
import type { GuideStep } from "@shared/onboarding";

const CHAPTERS = new Set(["establishment", "self-sufficiency", "command", "expansion", "influence"]);
/** From the id of a notice (lib/strategicEvents.ts). Null: nothing to say. */
export function lineForEvent(id: string): string | null {
  const [kind, ...rest] = id.split(":");
  switch (kind) {
    case "raid": return "battle.incoming";
    case "built": return `construction.${rest[1].replace(/_/g, "-")}.${rest[2] === "1" ? "complete" : "upgraded"}`;
    case "full": return "resources.full";
    case "trade": return "market.filled";
    case "officer": return "officer.ready";
    case "regroup": return "command.regrouped";
    case "chapter": { const name = rest.join(":").toLowerCase(); return CHAPTERS.has(name) ? `campaign.${name}.done` : "campaign.chapter.complete"; }
    default: return null;
  }
}
export const linesForBattleEnd = (side: "attack" | "defend", won: boolean): string => (side === "attack" ? (won ? "battle.victory" : "battle.defeat") : won ? "battle.held" : "battle.breached");

const GUIDE: Record<GuideStep, readonly string[]> = {
  explore: ["onboarding.explore.001", "onboarding.explore.002"], claim: ["onboarding.claim.001", "onboarding.terrain.001", "onboarding.terrain.002"], base: ["onboarding.base.001", "onboarding.base.002"], resources: ["onboarding.resources.001", "onboarding.resources.iron.001"],
  headquarters: ["onboarding.headquarters.001", "onboarding.headquarters.002"], mine: ["onboarding.mine.001"], collect: ["onboarding.collect.001"], commander: ["onboarding.command.001", "onboarding.officers.001"],
  battle: ["onboarding.defence.001", "onboarding.war-room.001", "onboarding.attack.001"], market: ["onboarding.market.001", "onboarding.market.002"], next: ["onboarding.complete.001", "onboarding.complete.002"],
};
export const linesForGuide = (step: GuideStep): readonly string[] => GUIDE[step];
