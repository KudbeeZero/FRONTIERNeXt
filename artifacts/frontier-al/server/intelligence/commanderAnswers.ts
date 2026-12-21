/**
 * Shared, deterministic answers to a Commander's questions.
 *
 * One service serves the Tactical Terminal, the MCP tool and the globe focus, so every surface
 * reports the same facts. Input is viewer-scoped state (other players' economies are redacted), and
 * every answer cites the plots it is based on, so the globe can show exactly what was used.
 *
 * Nothing here spends resources, changes state or calls the chain.
 */
import type { GameState } from "@shared/schema";
import { UPGRADE_COSTS } from "@shared/schema";
import { scopeGameStateFor } from "../stateScope";
import { buildCommanderBriefing } from "./commanderBriefing";

export const COMMANDER_QUESTIONS = [
  "civilization",
  "attention",
  "afford_upgrade",
  "expand",
  "under_attack",
  "vulnerable",
] as const;
export type CommanderQuestion = (typeof COMMANDER_QUESTIONS)[number];

export interface FocusTarget {
  parcelId: string;
  plotId: number;
  lat: number;
  lng: number;
  reason: string;
}

export type CommanderAction =
  | { kind: "show_on_globe"; parcelId: string }
  | { kind: "inspect_territory"; parcelId: string }
  | { kind: "review_resources" }
  | { kind: "view_defenses"; parcelId: string };

export interface CommanderAnswer {
  question: CommanderQuestion;
  answer: string;
  evidencePlotIds: number[];
  focus: FocusTarget | null;
  actions: CommanderAction[];
  generatedAt: number;
}

/** Map free text to one supported question, or null. Deterministic keyword rules only. */
// Routing order, first match wins: vulnerable > expand > afford > attack > attention > civilization.
// Vulnerability and expansion wording win over attack wording ("vulnerable to attack" is a
// vulnerability question); "what can I afford to defend against attacks" is an attack question.
export function questionFromText(text: string): CommanderQuestion | null {
  const t = text.toLowerCase();
  if (/\bvulnerab|weakest|most exposed/.test(t)) return "vulnerable";
  if (/\bexpand\b|\bsettle\b|\bclaim (unclaimed|new|more)\b|should i claim|where should i (expand|settle|build)/.test(t)) return "expand";
  if (/\bupgrade|what can i afford(?! to defend)|can i afford to (upgrade|build)(?! defen)/.test(t)) return "afford_upgrade";
  if (/attack|incoming|threat/.test(t)) return "under_attack";
  if (/attention|which territory/.test(t)) return "attention";
  if (/doing|civilization|how is|status/.test(t)) return "civilization";
  return null;
}

/** Squared chord distance on the sphere, used only to rank candidate plots against each other. */
function chordDistance(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const toRad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * toRad;
  const dLng = (b.lng - a.lng) * toRad;
  return Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * toRad) * Math.cos(b.lat * toRad) * Math.sin(dLng / 2) ** 2;
}

export function answerCommanderQuestion(input: {
  state: GameState;
  viewerId: string;
  question: CommanderQuestion;
  now: number;
  since: number;
}): CommanderAnswer {
  const { state, viewerId, question, now, since } = input;
  const scoped = scopeGameStateFor(state, viewerId);
  const briefing = buildCommanderBriefing({ state, viewerId, now, since });
  // Plot order, whatever order storage returns the parcels in.
  const owned = scoped.parcels.filter((p) => p.ownerId === viewerId).sort((a, b) => a.plotId - b.plotId);
  const byId = new Map(owned.map((p) => [p.id, p]));

  const result = (
    answer: string,
    evidencePlotIds: number[],
    focus: FocusTarget | null,
    actions: CommanderAction[],
  ): CommanderAnswer => ({ question, answer, evidencePlotIds, focus, actions, generatedAt: now });
  const focusOf = (parcelId: string, reason: string): FocusTarget | null => {
    const p = byId.get(parcelId);
    return p ? { parcelId: p.id, plotId: p.plotId, lat: p.lat, lng: p.lng, reason } : null;
  };
  const ownActions = (parcelId: string): CommanderAction[] => [
    { kind: "show_on_globe", parcelId },
    { kind: "inspect_territory", parcelId },
    { kind: "view_defenses", parcelId },
  ];
  const reviewResources: CommanderAction = { kind: "review_resources" };
  const lowestDefenceFirst = (a: { defenseLevel?: number; plotId: number }, b: { defenseLevel?: number; plotId: number }) =>
    (a.defenseLevel ?? 0) - (b.defenseLevel ?? 0) || a.plotId - b.plotId;

  if (question === "civilization") {
    const e = briefing.economy;
    const biomes = Object.entries(briefing.owned.byBiome).map(([b, n]) => `${n} ${b}`).join(", ") || "none";
    const cmd = briefing.activeCommander;
    const commander = !cmd
      ? "You have no active Commander."
      : cmd.lockedUntil !== null && cmd.lockedUntil > now
        ? `Your ${cmd.tier} Commander is deployed until ${new Date(cmd.lockedUntil).toISOString()}.`
        : `Your ${cmd.tier} Commander (attack bonus ${cmd.attackBonus}) is ready.`;
    return result(
      `You hold ${briefing.owned.parcels} territor${briefing.owned.parcels === 1 ? "y" : "ies"} (${biomes}), ` +
        `averaging defence ${briefing.owned.averageDefense}. Stores: ${e.iron} iron, ${e.fuel} fuel, ` +
        `${e.crystal} crystal, ${e.ascend} ASCEND. ${commander}`,
      owned.map((p) => p.plotId),
      null,
      [reviewResources],
    );
  }

  if (question === "attention") {
    // A territory under attack outranks a merely weak one, whatever its plot number.
    const first = briefing.attention.find((a) => a.reason === "under attack now") ?? briefing.attention[0];
    if (!first) return result("No territory needs your attention right now.", [], null, []);
    const p = byId.get(first.parcelId)!;
    return result(
      `Plot ${p.plotId} needs you first: ${first.reason}.`,
      [p.plotId],
      focusOf(first.parcelId, first.reason),
      ownActions(first.parcelId),
    );
  }

  if (question === "afford_upgrade") {
    const e = briefing.economy;
    const target = [...owned].sort(lowestDefenceFirst)[0];
    if (!target) return result("You hold no territory to upgrade yet.", [], null, [reviewResources]);
    const affordable = Object.entries(UPGRADE_COSTS).filter(([, c]) => e.iron >= c.iron && e.fuel >= c.fuel);
    const defenceAffordable = affordable.some(([name]) => name === "defense");
    const list = affordable.length
      ? affordable.map(([name, c]) => `${name} (${c.iron} iron, ${c.fuel} fuel)`).join("; ")
      : "nothing yet";
    return result(
      `With ${e.iron} iron and ${e.fuel} fuel you can afford: ${list}. ` +
        (defenceAffordable
          ? `Plot ${target.plotId} has the lowest defence (${target.defenseLevel ?? 0}), the best place for a defence upgrade.`
          : `Plot ${target.plotId} has the lowest defence (${target.defenseLevel ?? 0}).`),
      [target.plotId],
      focusOf(target.id, defenceAffordable ? "lowest defence: upgrade candidate" : "lowest defence"),
      [...ownActions(target.id), reviewResources],
    );
  }

  if (question === "expand") {
    if (owned.length === 0) return result("You have no territory to expand from yet.", [], null, [reviewResources]);
    // Only plots with a price can be bought; the purchase path rejects the rest.
    const unclaimed = scoped.parcels.filter((p) => !p.ownerId && !p.activeBattleId && p.biome !== "water" && typeof p.purchasePriceAlgo === "number");
    let best: { target: (typeof unclaimed)[number]; from: (typeof owned)[number]; d: number } | null = null;
    for (const u of unclaimed) {
      for (const o of owned) {
        const d = chordDistance(u, o);
        if (!best || d < best.d || (d === best.d && u.plotId < best.target.plotId)) best = { target: u, from: o, d };
      }
    }
    if (!best) return result("No unclaimed land is available right now.", [], null, []);
    const { target, from } = best;
    return result(
      `Expand toward plot ${target.plotId} (${target.biome}), the nearest unclaimed land to your plot ${from.plotId}.`,
      [target.plotId, from.plotId],
      { parcelId: target.id, plotId: target.plotId, lat: target.lat, lng: target.lng, reason: "nearest unclaimed land" },
      [{ kind: "show_on_globe", parcelId: target.id }, { kind: "inspect_territory", parcelId: target.id }],
    );
  }

  if (question === "under_attack") {
    const hit = briefing.threats.find((t) => byId.has(t.targetParcelId));
    const lost = briefing.threats.find((t) => !byId.has(t.targetParcelId));
    // Every owned plot in battle, in plot order.
    const inBattle = owned.filter((c) => c.activeBattleId);
    if (!hit && !lost && inBattle.length === 0) return result("No one is attacking you right now.", [], null, []);

    const targetPlot = hit ? byId.get(hit.targetParcelId) : undefined;
    const others = inBattle.filter((c) => !hit || c.id !== hit.targetParcelId);
    const lines: string[] = [];
    if (hit && targetPlot) {
      lines.push(`${hit.attackerName} is attacking plot ${targetPlot.plotId}, resolving at ${new Date(hit.resolvesAt).toISOString()}.`);
    } else if (lost && inBattle.length === 0) {
      // The pending attack names a plot the viewer no longer holds, and nothing of theirs is in battle.
      lines.push(`An attack against you is pending on a plot you no longer hold, resolving at ${new Date(lost.resolvesAt).toISOString()}.`);
    }
    // A contested territory always gets a line, even when no attack record matches it.
    for (const c of others) lines.push(`Plot ${c.plotId} is in a battle now.`);

    // Each plot the text names is cited once, so the globe highlights exactly those.
    const cited = [...new Set([...(targetPlot ? [targetPlot.plotId] : []), ...others.map((c) => c.plotId)])];
    const focusPlot = targetPlot ?? others[0];
    return result(
      lines.join(" "),
      cited,
      focusPlot ? focusOf(focusPlot.id, "under attack") : null,
      focusPlot ? ownActions(focusPlot.id) : [],
    );
  }

  // vulnerable: contested first, then the lowest defence, then the lowest plot id.
  const worst = [...owned].sort((a, b) =>
    (a.activeBattleId ? 0 : 1) - (b.activeBattleId ? 0 : 1) || lowestDefenceFirst(a, b),
  )[0];
  if (!worst) return result("You hold no territory to defend.", [], null, []);
  const why = worst.activeBattleId ? "it is under attack now" : `defence level ${worst.defenseLevel ?? 0} is the lowest you hold`;
  return result(
    `Your most vulnerable territory is plot ${worst.plotId} (${worst.biome}): ${why}.`,
    [worst.plotId],
    focusOf(worst.id, "most vulnerable"),
    ownActions(worst.id),
  );
}
