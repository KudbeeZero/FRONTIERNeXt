/**
 * Builds, checks and stores the lasting replay of a settled battle. It reads finished records and returns a value: there is no database
 * handle in here, so it cannot settle a battle, pay, or change an owner. The records in PostgreSQL stay the truth; a lost archive is rebuilt.
 */
import { createHash } from "node:crypto";
import { promisify } from "node:util";
import { gunzip, gzip } from "node:zlib";
import { REPLAY_FORMAT, RULESET, type ReplayArchive, type ReplayEvent } from "@shared/battleReplay";
import { stableStringify, type BattleSnapshot } from "@shared/combatProfile";
import type { ObjectStore } from "../../objectStore/store";
import { hashSeed } from "./random";
import { resolveBattleFromPowers } from "./resolve";
import { BASE_DEFENSE_POWER, BIOME_DEFENSE_MOD, IMPROVEMENT_DEFENSE_PER_LEVEL, MORALE_ATTACK_PENALTY, ORBITAL_HAZARD_DEFENSE_PENALTY } from "./tuning";

const MAX_BYTES = 256 * 1024;

export interface FinishedBattle {
  id: string; startTs: number; attackerPower: number; defenderPower: number; troops: number;
  burned: { iron: number; fuel: number; crystal: number }; led: boolean; snapshot: BattleSnapshot | null; influenceDamage: number;
  replay: { attackerName: string; defenderName: string; randFactor: number; outcome: "attacker_wins" | "defender_wins"; plotId: number; biome: string; /** null: what was taken was not kept. */ spoils: { iron: number; fuel: number; crystal: number } | null; resolvedAt: number };
  /** Real things that happened between launch and end, already in words that name no id. */
  meanwhile?: { ts: number; side: "attacker" | "defender"; text: string }[];
}

const n = (x: number) => String(Math.round(x * 100) / 100);
const seal = (a: Omit<ReplayArchive, "integrity">): ReplayArchive => ({ ...a, integrity: createHash("sha256").update(stableStringify(a)).digest("hex") });

export function buildReplayArchive(b: FinishedBattle): ReplayArchive {
  const { replay: r, snapshot } = b, end = Math.max(0, r.resolvedAt - b.startTs), won = r.outcome === "attacker_wins";
  const told: Omit<ReplayEvent, "seq">[] = [], add = (e: Omit<ReplayEvent, "seq">) => told.push(e), at = 0;
  add({ at, kind: "launched", basis: "launch", side: "attacker", text: `${r.attackerName} attacks plot ${r.plotId}` });

  const defence = snapshot?.profile.targetDefense, mods = snapshot?.profile.modifiers ?? [];
  add({ at, kind: "strength", basis: "launch", side: "attacker", text: `${b.troops} troops, ${b.burned.iron} iron, ${b.burned.fuel} fuel${b.burned.crystal ? `, ${b.burned.crystal} crystal` : ""}${b.led ? ", led by an officer" : ""}`, power: b.attackerPower });
  if (mods.some((m) => m.source === "debuff.morale")) add({ at, kind: "morale", basis: "rules", side: "attacker", text: `Low morale weakens the attack by ${Math.round(MORALE_ATTACK_PENALTY * 100)}%` });
  const radar = mods.find((m) => m.source === "defense.radar");
  if (radar) add({ at, kind: "defence", basis: "rules", side: "defender", text: `Radar warning weakens the attack by ${100 - radar.value}%` });
  if (defence) {
    add({ at, kind: "defence", basis: "rules", side: "defender", text: `Defence level ${defence.defenseLevel}`, power: defence.defenseLevel * BASE_DEFENSE_POWER });
    for (const i of defence.improvements) if (["turret", "shield_gen", "fortress"].includes(i.type)) add({ at, kind: "defence", basis: "rules", side: "defender", text: `${{ turret: "Turret", shield_gen: "Shield generator", fortress: "Fortress" }[i.type as "turret"]}, level ${i.level}`, power: i.level * IMPROVEMENT_DEFENSE_PER_LEVEL });
    const land = BIOME_DEFENSE_MOD[defence.biome] ?? 1;
    if (land !== 1) add({ at, kind: "terrain", basis: "rules", side: "defender", text: `The ${defence.biome} multiplies the defence by ${n(land)}` });
    if (defence.orbitalHazardActive) add({ at, kind: "hazard", basis: "rules", side: "defender", text: `Falling debris weakens the defence by ${Math.round(ORBITAL_HAZARD_DEFENSE_PENALTY * 100)}%` });
  }
  for (const m of [...(b.meanwhile ?? [])].sort((x, y) => x.ts - y.ts)) if (m.ts >= b.startTs && m.ts <= r.resolvedAt) add({ at: m.ts - b.startTs, kind: "meanwhile", basis: "recorded", side: m.side, text: m.text });

  add({ at: end, kind: "chance", basis: "settled", side: null, text: `Fortune ${r.randFactor === 0 ? "favours nobody" : `changes the attack by ${r.randFactor > 0 ? "+" : ""}${r.randFactor}%`}` });
  add({ at: end, kind: "outcome", basis: "settled", side: won ? "attacker" : "defender", text: `${won ? `${r.attackerName} wins the raid` : `${r.defenderName} holds`}: ${n(b.attackerPower * (1 + r.randFactor / 100))} against ${n(b.defenderPower)}` });
  if (won) add({ at: end, kind: "spoils", basis: "settled", side: "attacker", text: r.spoils ? `Taken: ${r.spoils.iron} iron, ${r.spoils.fuel} fuel, ${r.spoils.crystal} crystal. The plot keeps its owner` : "What was taken is not in the records. The plot keeps its owner" });
  if (b.influenceDamage) add({ at: end, kind: "influence", basis: "settled", side: "defender", text: `Influence on the plot falls by ${n(b.influenceDamage)}` });

  return seal({
    format: REPLAY_FORMAT, ruleset: RULESET, battleId: b.id, launchedAt: b.startTs, settledAt: r.resolvedAt, place: { plotId: r.plotId, biome: r.biome },
    attacker: { name: r.attackerName, power: b.attackerPower }, defender: { name: r.defenderName, power: b.defenderPower }, seed: hashSeed(b.id, b.startTs), chance: r.randFactor, outcome: r.outcome,
    sent: { troops: b.troops, ...b.burned, led: b.led }, ...(defence && { works: { level: defence.defenseLevel, improvements: defence.improvements.map(({ type, level }) => ({ type, level })) } }),
    ...(r.spoils && { spoils: r.spoils }), events: told.map((e, seq) => ({ seq, ...e })),
  });
}

export type ReplayFault = "unknown format" | "unknown rules" | "changed" | "result does not follow from the rules";
/** Is it whole, and does its result follow from its own strengths and seed? Works out the sum again; changes nothing. */
export function checkReplay(a: ReplayArchive): ReplayFault | null {
  if (a?.format !== REPLAY_FORMAT) return "unknown format";
  const { integrity, ...rest } = a;
  if (seal(rest).integrity !== integrity) return "changed";
  if (a.ruleset !== RULESET) return "unknown rules";
  const again = resolveBattleFromPowers(a.attacker.power, a.defender.power, hashSeed(a.battleId, a.launchedAt));
  return a.seed === hashSeed(a.battleId, a.launchedAt) && again.outcome === a.outcome && again.randFactor === a.chance ? null : "result does not follow from the rules";
}

const keyOf = (id: string) => { if (!/^[\w-]{1,64}$/.test(id)) throw new Error("not a battle id"); return `replays/1/${id.slice(0, 2)}/${id}.json.gz`; };

export async function saveReplay(store: ObjectStore, a: ReplayArchive): Promise<number> {
  const fault = checkReplay(a);
  if (fault) throw new Error(`replay not saved: ${fault}`);
  const body = await promisify(gzip)(JSON.stringify(a), { level: 9 });
  await store.put(keyOf(a.battleId), body, { contentType: "application/gzip", cacheControl: "private, no-store" });
  return body.length;
}

/** The stored replay, or a new one from the lasting records when it is missing, damaged or the storage does not answer. */
export async function loadReplay(store: ObjectStore | null, battleId: string, rebuild: () => Promise<ReplayArchive | null>): Promise<{ replay: ReplayArchive; from: "storage" | "records" } | null> {
  try {
    const body = await store?.get(keyOf(battleId));
    if (body) {
      const a = JSON.parse((await promisify(gunzip)(body, { maxOutputLength: MAX_BYTES })).toString("utf8")) as ReplayArchive;
      if (a.battleId === battleId && !checkReplay(a)) return { replay: a, from: "storage" };
    }
  } catch { /* the records below are the truth; storage is only the quick way */ }
  const replay = await rebuild();
  return replay && { replay, from: "records" };
}
