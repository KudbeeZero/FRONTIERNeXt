/**
 * Officer careers on the server. Every change runs in one transaction that first locks the player's row, the same lock every
 * collection, construction and attack of that player takes, so two requests can never both act on the old state.
 *
 * Time only moves forward: before anything changes what a post adds, the base is settled to now under the OLD crew and only
 * then given the new one. A reassignment can therefore never earn a minute in the past.
 *
 * Locks are always taken in the order player, land, base, career rows. A sale or a won strike holds the land and then ends the
 * posts on it (trigger in migration 0025), so holding the land first means the two wait for each other and never deadlock.
 */
import { and, asc, desc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import type { drizzle } from "drizzle-orm/node-postgres";
import type { CommanderAvatar } from "@shared/schema";
import { emptyStock, settle, type BaseState, type Buildings, type Crew } from "@shared/territory";
import { WEAPON_BY_ID } from "@shared/weapons";
import type { OwnedWeapon } from "@shared/weapons/profile";
import {
  ATTRIBUTES, DUTIES, allocationProblem, courseOf, crewOf, dutyEffect, earnedQuals, leadEffect, overallOf, pointsEarned, pointsSpent, postKey,
  postProblem, potentialOf, promotionOf, ratingsOf, weaponProblem, xpOf, MASTERY, QUALIFICATIONS,
  type Allocation, type BattleRecord, type CourseCounts, type CourseId, type Duty, type Effect, type LeadEffect, type OfficerCareer, type OfficerLogEntry,
  type OfficerPost, type OfficerRoster, type PostPlace, type QualLevels, type Service,
} from "@shared/officers";
import { db } from "../db";
import { battles, officerLog, officerPosts, officerRecords, parcels, players, subParcels, territoryBases, territoryPlayers } from "../db-schema";
import { TerritoryError, type PlotRow } from "../territory/store";
import { stateFor, terrainFor } from "../territory/service";
import { officerEffectsOn, officersOn } from "./config";

type DB = ReturnType<typeof drizzle>;
type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];
type Row = typeof officerRecords.$inferSelect;
type PostRow = typeof officerPosts.$inferSelect;
type Training = { course: CourseId; startedAt: number; endsAt: number };

const no = (message: string, status = 409) => new TerritoryError(message, status);
const weaponSpec = (specId: string) => WEAPON_BY_ID[specId];

const blank = (officerId: string, playerId: string): Row => ({
  officerId, playerId, rank: 0, allocation: {}, service: {}, duty: null, dutySince: null, dutyEndedAt: null, courses: {}, training: null, quals: {}, weaponId: null, version: 0,
});

/** Close what time has closed: a finished course, a post that ended with the land. Pure, so a read and a write agree. */
function upToDate(row: Row, now: number): Row {
  let r = row;
  if (r.dutyEndedAt !== null && r.duty && r.dutySince !== null) r = { ...r, service: served(r, r.dutyEndedAt), duty: null, dutySince: null, dutyEndedAt: null };
  const t = r.training as Training | null;
  if (t && t.endsAt <= now) {
    const courses = { ...(r.courses as CourseCounts), [t.course]: ((r.courses as CourseCounts)[t.course] ?? 0) + 1 };
    r = { ...r, training: null, courses, allocation: t.course === "reassessment" ? {} : r.allocation };
  }
  return r;
}
/** Service including the present duty. Commanding several territories at once still counts each minute once. */
function served(r: Row, until: number): Service {
  const s = { ...(r.service as Service) };
  if (r.duty && r.dutySince !== null) s[r.duty as Duty] = (s[r.duty as Duty] ?? 0) + Math.max(0, until - r.dutySince) / 60_000;
  return s;
}

function careerOf(o: CommanderAvatar, r: Row, fought: BattleRecord, posts: OfficerPost[], weapons: OwnedWeapon[], now: number): OfficerCareer {
  const service = served(r, now), courses = r.courses as CourseCounts, allocation = r.allocation as Allocation;
  const xp = xpOf({ service, battles: fought, courses }), ratings = ratingsOf(o.tier, allocation), quals = r.quals as QualLevels;
  const earned = Object.fromEntries(Object.entries(earnedQuals({ service, battles: fought, courses })).filter(([id, n]) => (n ?? 0) > (quals[id as keyof QualLevels] ?? 0)));
  const w = r.weaponId ? weapons.find((x) => x.id === r.weaponId) : undefined;
  return {
    id: o.id, name: o.name, tier: o.tier, attackBonus: o.attackBonus, rank: r.rank, xp, points: { earned: pointsEarned(xp), spent: pointsSpent(o.tier, allocation) },
    allocation, ratings, overall: overallOf(ratings), potential: potentialOf(o.tier, allocation), quals, earned, service, battles: fought, courses,
    training: r.training as Training | null, weapon: w ? { id: w.id, specId: w.specId } : null,
    restingUntil: o.lockedUntil && o.lockedUntil > now ? o.lockedUntil : null, posts, version: r.version,
  };
}

const plotColumns = { id: parcels.id, plotId: parcels.plotId, lat: parcels.lat, lng: parcels.lng, biome: parcels.biome, richness: parcels.richness, ownerId: parcels.ownerId, activeBattleId: parcels.activeBattleId,
  purchasePriceAlgo: parcels.purchasePriceAlgo, influence: parcels.influence, defenseLevel: parcels.defenseLevel, yieldMultiplier: parcels.yieldMultiplier };

async function battleRecords(q: DB | Tx, playerId: string): Promise<Map<string, BattleRecord>> {
  const rows = await q.select({ id: battles.commanderId, led: sql<number>`count(*)::int`, won: sql<number>`(count(*) filter (where ${battles.outcome} = 'attacker_wins'))::int` })
    .from(battles).where(and(eq(battles.attackerId, playerId), eq(battles.status, "resolved"), isNotNull(battles.commanderId))).groupBy(battles.commanderId);
  return new Map(rows.map((r) => [r.id!, { led: r.led, won: r.won }]));
}

const subColumns = { id: subParcels.id, parentPlotId: subParcels.parentPlotId, subIndex: subParcels.subIndex, activeBattleId: subParcels.activeBattleId };
/** The land this player can post officers to. Only their own rows are read, never the world. */
async function placesOf(q: DB | Tx, playerId: string, now: number): Promise<PostPlace[]> {
  const [own, subs] = await Promise.all([
    q.select({ plot: plotColumns, base: territoryBases }).from(parcels).leftJoin(territoryBases, eq(territoryBases.parcelId, parcels.id)).where(eq(parcels.ownerId, playerId)),
    q.select(subColumns).from(subParcels).where(eq(subParcels.ownerId, playerId)),
  ]);
  const other = Array.from(new Set(subs.map((s) => s.parentPlotId))).filter((id) => !own.some((o) => o.plot.plotId === id));
  const parents = other.length ? await q.select(plotColumns).from(parcels).where(inArray(parcels.plotId, other)) : [];
  const place = (plot: { id: string; plotId: number; biome: string; activeBattleId: string | null }, buildings: Buildings, owned: boolean): PostPlace => ({
    owned, parcelId: plot.id, plotId: plot.plotId, biome: plot.biome, buildings, underAttack: !!plot.activeBattleId,
    subplots: subs.filter((s) => s.parentPlotId === plot.plotId).map((s) => ({ id: s.id, subIndex: s.subIndex, underAttack: !!s.activeBattleId })).sort((a, b) => a.subIndex - b.subIndex),
  });
  // A building that finished since the last visit already stands; "own" is false for a plot that is only the parent of a subplot.
  const standing = (b: typeof territoryBases.$inferSelect | null): Buildings => {
    if (!b) return {};
    const c = b.construction as BaseState["construction"];
    return { ...(b.buildings as Buildings), ...(c && c.completesAt <= now && b.ownerId === playerId ? { [c.type]: c.level } : {}) };
  };
  return [...own.map((o) => place(o.plot, standing(o.base), true)), ...parents.map((p) => place(p, {}, false))].sort((a, b) => a.plotId - b.plotId);
}

const toPost = (p: PostRow, places: readonly PostPlace[]): OfficerPost => {
  const at = places.find((x) => x.parcelId === p.parcelId);
  return { key: p.key, duty: p.duty as Duty, parcelId: p.parcelId, plotId: at?.plotId ?? 0, subParcelId: p.subParcelId, subIndex: at?.subplots.find((s) => s.id === p.subParcelId)?.subIndex ?? null, since: p.since, effect: p.effect as Effect };
};

export async function getRoster(db: DB, playerId: string, now: number): Promise<OfficerRoster> {
  if (!officersOn()) return { enabled: false, effects: false, now, officers: [], places: [], weapons: [] };
  const [[player], rows, posts, fought, places] = await Promise.all([
    db.select({ commanders: players.commanders, weaponProfile: players.weaponProfile }).from(players).where(eq(players.id, playerId)),
    db.select().from(officerRecords).where(eq(officerRecords.playerId, playerId)),
    db.select().from(officerPosts).where(eq(officerPosts.playerId, playerId)),
    battleRecords(db, playerId), placesOf(db, playerId, now),
  ]);
  if (!player) throw no("Player not found", 404);
  const officers = (player.commanders as CommanderAvatar[]).map((o) => careerOf(o, upToDate(rows.find((r) => r.officerId === o.id) ?? blank(o.id, playerId), now),
    fought.get(o.id) ?? { led: 0, won: 0 }, posts.filter((p) => p.officerId === o.id).map((p) => toPost(p, places)), player.weaponProfile?.ownedWeapons ?? [], now));
  return { enabled: true, effects: officerEffectsOn(), now, officers, places, weapons: (player.weaponProfile?.ownedWeapons ?? []).map(({ id, specId }) => ({ id, specId })) };
}

export async function getLog(db: DB, playerId: string, officerId: string): Promise<OfficerLogEntry[]> {
  const rows = await db.select().from(officerLog).where(and(eq(officerLog.playerId, playerId), eq(officerLog.officerId, officerId))).orderBy(desc(officerLog.id)).limit(60);
  return rows.map(({ id, officerId: o, ts, kind, text }) => ({ id, officerId: o, ts, kind, text }));
}

// ── Changes ──────────────────────────────────────────────────────────────────

interface Desk { tx: Tx; playerId: string; now: number; officer: CommanderAvatar; row: Row; posts: PostRow[]; career: OfficerCareer; weapons: OwnedWeapon[] }

async function openDesk(tx: Tx, playerId: string, officerId: string, now: number): Promise<Desk> {
  const [player] = await tx.select({ commanders: players.commanders, weaponProfile: players.weaponProfile }).from(players).where(eq(players.id, playerId)).for("update");
  if (!player) throw no("Player not found", 404);
  const officer = (player.commanders as CommanderAvatar[]).find((o) => o.id === officerId);
  if (!officer) throw no("You have no such officer", 404);
  await tx.insert(officerRecords).values({ officerId, playerId }).onConflictDoNothing();
  const [stored] = await tx.select().from(officerRecords).where(eq(officerRecords.officerId, officerId)).for("update");
  if (stored.playerId !== playerId) throw no("You have no such officer", 404);
  const row = upToDate(stored, now), posts = await tx.select().from(officerPosts).where(eq(officerPosts.officerId, officerId)).orderBy(asc(officerPosts.since));
  const fought = (await battleRecords(tx, playerId)).get(officerId) ?? { led: 0, won: 0 }, weapons = player.weaponProfile?.ownedWeapons ?? [];
  return { tx, playerId, now, officer, row, posts, weapons, career: careerOf(officer, row, fought, posts.map((p) => toPost(p, [])), weapons, now) };
}
const save = (d: Desk, change: Partial<Row>) => d.tx.update(officerRecords).set({ ...d.row, ...change, version: d.row.version + 1 }).where(eq(officerRecords.officerId, d.officer.id));
const log = (tx: Tx, playerId: string, officerId: string, ts: number, kind: string, text: string) => tx.insert(officerLog).values({ playerId, officerId, ts, kind, text });

/** Settle the base to `now` with whoever was posted until now, then store what the present posts add from here on. */
async function changeCrew(tx: Tx, playerId: string, parcelId: string, now: number): Promise<void> {
  const [plot] = await tx.select(plotColumns).from(parcels).where(eq(parcels.id, parcelId));
  if (!plot || plot.ownerId !== playerId) return;
  const [b] = await tx.select().from(territoryBases).where(eq(territoryBases.parcelId, parcelId)).for("update");
  const base = b ? { ownerId: b.ownerId, crew: officerEffectsOn() ? (b.crew as Crew | null) : null, state: { buildings: b.buildings as Buildings, construction: b.construction as BaseState["construction"], stock: { ...emptyStock(), ...(b.stock as object) }, accruedAt: b.accruedAt, rewardProgress: b.rewardProgress } } : null;
  const settled = settle(stateFor(base, playerId, now), terrainFor(plot as PlotRow, base, playerId), now);
  const posts = await tx.select().from(officerPosts).where(and(eq(officerPosts.parcelId, parcelId), eq(officerPosts.playerId, playerId)));
  const row = { ownerId: playerId, buildings: settled.buildings, construction: settled.construction, stock: settled.stock, accruedAt: settled.accruedAt, rewardProgress: settled.rewardProgress ?? 0, crew: crewOf(posts.map((p) => p.effect as Effect)) };
  await tx.insert(territoryBases).values({ parcelId, ...row }).onConflictDoUpdate({ target: territoryBases.parcelId, set: row });
}

/** After ratings or qualifications changed: the present posts work with the new figures, from now on. */
async function refreshPosts(d: Desk, allocation: Allocation, quals: QualLevels): Promise<void> {
  const ratings = ratingsOf(d.officer.tier, allocation);
  for (const p of d.posts) {
    await d.tx.update(officerPosts).set({ effect: dutyEffect(ratings, quals, p.duty as Duty) }).where(eq(officerPosts.key, p.key));
    if (!p.subParcelId) await changeCrew(d.tx, d.playerId, p.parcelId, d.now);
  }
}

async function endPost(tx: Tx, playerId: string, row: Row, p: PostRow, left: number, now: number, why: string): Promise<Row> {
  await tx.delete(officerPosts).where(eq(officerPosts.key, p.key));
  if (!p.subParcelId) await changeCrew(tx, playerId, p.parcelId, now);
  await log(tx, playerId, row.officerId, now, "relieved", why);
  const next: Row = left ? { ...row, version: row.version + 1 } : { ...row, service: served(row, now), duty: null, dutySince: null, version: row.version + 1 };
  await tx.update(officerRecords).set(next).where(eq(officerRecords.officerId, row.officerId));
  return next;
}

export interface Actor { playerId: string; officerId: string }

export class OfficerService {
  /** `clock` is the server's time; a test may pass its own. Read after the lock is held, so waiting requests never act in the past. */
  constructor(private db: DB, private clock: () => number = Date.now) {}

  private async at<T>(a: Actor, fn: (d: Desk) => Promise<T>, land: { parcelId?: string; subParcelId?: string | null } = {}): Promise<OfficerRoster> {
    if (!officersOn()) throw no("Officer careers are not switched on in this game", 404);
    await this.db.transaction(async (tx) => {
      await tx.select({ id: players.id }).from(players).where(eq(players.id, a.playerId)).for("update");
      const held = await tx.select({ p: officerPosts.parcelId, s: officerPosts.subParcelId }).from(officerPosts).where(and(eq(officerPosts.officerId, a.officerId), eq(officerPosts.playerId, a.playerId)));
      const plots = [...held.filter((h) => !h.s).map((h) => h.p), ...(land.parcelId ? [land.parcelId] : [])], subs = [...held.map((h) => h.s), land.subParcelId].filter((x): x is string => !!x);
      if (plots.length) await tx.select({ id: parcels.id }).from(parcels).where(inArray(parcels.id, plots)).orderBy(asc(parcels.id)).for("share");
      if (subs.length) await tx.select({ id: subParcels.id }).from(subParcels).where(inArray(subParcels.id, subs)).orderBy(asc(subParcels.id)).for("share");
      await fn(await openDesk(tx, a.playerId, a.officerId, this.clock()));
    });
    return getRoster(this.db, a.playerId, this.clock());
  }

  /** Confirm a build. `version` is what the player was looking at: a second click, or another tab, cannot spend twice. */
  develop(a: Actor & { allocation: Allocation; version: number }) {
    return this.at(a, async (d) => {
      const to = Object.fromEntries(ATTRIBUTES.filter((k) => a.allocation[k]).map((k) => [k, a.allocation[k]])) as Allocation;
      if (a.version !== d.row.version) throw no("This officer has changed since you opened the builder. Look again before confirming");
      if (d.row.training) throw no(`${d.officer.name} is at the Academy`);
      if (Object.keys(a.allocation).some((k) => !(ATTRIBUTES as readonly string[]).includes(k))) throw no("Unknown attribute", 400);
      const problem = allocationProblem({ tier: d.officer.tier, rank: d.row.rank, xp: d.career.xp, from: d.row.allocation as Allocation, to });
      if (problem) throw no(problem);
      const spent = pointsSpent(d.officer.tier, to) - d.career.points.spent;
      if (spent <= 0) throw no("Nothing was changed");
      await save(d, { allocation: to });
      await refreshPosts(d, to, d.row.quals as QualLevels);
      await log(d.tx, a.playerId, a.officerId, d.now, "trained", `Put ${spent} development ${spent === 1 ? "point" : "points"} into ${ATTRIBUTES.filter((k) => (to[k] ?? 0) > ((d.row.allocation as Allocation)[k] ?? 0)).join(", ")}`);
    });
  }

  promote(a: Actor & { rank: number }) {
    return this.at(a, async (d) => {
      if (a.rank === d.row.rank) return; // the same confirmation again
      const p = promotionOf({ rank: d.row.rank, xp: d.career.xp, quals: d.row.quals as QualLevels, courses: d.row.courses as CourseCounts });
      if (!p.next || a.rank !== p.next.id) throw no("That is not the next rank");
      const missing = p.requirements.find((r) => !r.met);
      if (missing) throw no(`Not ready: ${missing.label} ${missing.have} of ${missing.need}`);
      await save(d, { rank: p.next.id });
      await log(d.tx, a.playerId, a.officerId, d.now, "promoted", `Promoted to ${p.next.name}`);
    });
  }

  /** Enter earned qualifications in the record. Only from then on do they count. */
  award(a: Actor) {
    return this.at(a, async (d) => {
      const gained = Object.entries(d.career.earned) as [keyof QualLevels, number][];
      if (!gained.length) return;
      const quals = { ...(d.row.quals as QualLevels), ...Object.fromEntries(gained) };
      await save(d, { quals });
      await refreshPosts(d, d.row.allocation as Allocation, quals);
      for (const [id, n] of gained) await log(d.tx, a.playerId, a.officerId, d.now, "qualified", `${QUALIFICATIONS.find((q) => q.id === id)!.name}: ${MASTERY[n]}`);
    });
  }

  assign(a: Actor & { duty: Duty; parcelId: string; subParcelId?: string | null; replace?: boolean }) {
    return this.at(a, async (d) => {
      const { tx, playerId, now } = d;
      // The land's own row is already held (see `at`), so it cannot change hands between this check and the commit.
      if (a.duty === "garrison") {
        const [s] = await tx.select({ ownerId: subParcels.ownerId }).from(subParcels).where(eq(subParcels.id, a.subParcelId ?? ""));
        if (s?.ownerId !== playerId) throw no("You do not own this subplot", 403);
      } else {
        const [p] = await tx.select({ ownerId: parcels.ownerId }).from(parcels).where(eq(parcels.id, a.parcelId));
        if (p?.ownerId !== playerId) throw no("You do not own this territory", 403);
      }
      const place = (await placesOf(tx, playerId, now)).find((p) => p.parcelId === a.parcelId), key = postKey(a.duty, a.parcelId, a.subParcelId);
      const [holder] = await tx.select().from(officerPosts).where(eq(officerPosts.key, key));
      if (holder?.officerId === a.officerId) return; // the same confirmation again: the post, its start and its effect stay as they are
      const problem = postProblem(d.career, a.duty, place, now, a.subParcelId);
      if (problem) throw no(problem);
      if (holder) {
        if (!a.replace) throw no("Another officer holds this post");
        const [other] = await tx.select().from(officerRecords).where(eq(officerRecords.officerId, holder.officerId)).for("update");
        const left = (await tx.select({ key: officerPosts.key }).from(officerPosts).where(eq(officerPosts.officerId, holder.officerId))).length - 1;
        await endPost(tx, playerId, upToDate(other, now), holder, left, now, `Relieved by ${d.officer.name}`);
      }
      const effect = dutyEffect(d.career.ratings, d.row.quals as QualLevels, a.duty);
      await tx.insert(officerPosts).values({ key, officerId: a.officerId, playerId, duty: a.duty, parcelId: a.parcelId, subParcelId: a.duty === "garrison" ? a.subParcelId! : null, since: now, effect });
      await save(d, d.posts.length ? {} : { duty: a.duty, dutySince: now, dutyEndedAt: null });
      if (a.duty !== "garrison") await changeCrew(tx, playerId, a.parcelId, now);
      await log(tx, playerId, a.officerId, now, "assigned", `${DUTIES[a.duty].title}, plot #${place!.plotId}${a.duty === "garrison" ? `, subplot ${place!.subplots.find((s) => s.id === a.subParcelId)!.subIndex + 1}` : ""}`);
    }, a.duty === "garrison" ? { subParcelId: a.subParcelId } : { parcelId: a.parcelId });
  }

  /** Relieve from one post, or from all. */
  relieve(a: Actor & { key?: string }) {
    return this.at(a, async (d) => {
      let row = d.row, left = d.posts.length;
      for (const p of d.posts.filter((x) => !a.key || x.key === a.key)) row = await endPost(d.tx, d.playerId, row, p, --left, d.now, `Relieved as ${DUTIES[p.duty as Duty].title}`);
    });
  }

  train(a: Actor & { course: string; version: number }) {
    return this.at(a, async (d) => {
      const c = courseOf(a.course), n = d.officer.name;
      if (!c) throw no("No such course", 400);
      if (a.version !== d.row.version) throw no("This officer has changed since you opened the Academy. Look again before confirming");
      if (d.row.training) throw no(`${n} is already on a course`);
      if (d.posts.length) throw no(`${n} has a post. Relieve them first`);
      if (d.career.restingUntil) throw no(`${n} is resting after an attack`);
      if (c.id === "reassessment" && !d.career.points.spent) throw no(`${n} has no training to undo`);
      const paid = await d.tx.update(territoryPlayers).set({ food: sql`${territoryPlayers.food} - ${c.food}`, research: sql`${territoryPlayers.research} - ${c.research}` })
        .where(and(eq(territoryPlayers.playerId, a.playerId), sql`${territoryPlayers.food} >= ${c.food}`, sql`${territoryPlayers.research} >= ${c.research}`)).returning({ id: territoryPlayers.playerId });
      if (!paid.length) throw no(`${c.name} costs ${c.food} food and ${c.research} research`);
      await save(d, { training: { course: c.id, startedAt: d.now, endsAt: d.now + c.minutes * 60_000 } });
      await log(d.tx, a.playerId, a.officerId, d.now, "course", `Began ${c.name}`);
    });
  }

  /** Issue one of the player's own weapons to this officer, or take it back (null). A weapon is with one officer at a time. */
  equip(a: Actor & { weaponId: string | null }) {
    return this.at(a, async (d) => {
      if (a.weaponId === d.row.weaponId) return;
      if (d.career.restingUntil) throw no(`${d.officer.name} is resting after an attack. Weapons change afterwards`);
      if (a.weaponId) {
        const w = d.weapons.find((x) => x.id === a.weaponId), spec = w && weaponSpec(w.specId);
        if (!w || !spec) throw no("You do not own this weapon", 403);
        const problem = weaponProblem(d.career.ratings, spec);
        if (problem) throw no(problem);
        const [holder] = await d.tx.select({ id: officerRecords.officerId }).from(officerRecords).where(eq(officerRecords.weaponId, a.weaponId));
        if (holder) throw no("Another officer carries this weapon. Take it back first");
        await log(d.tx, a.playerId, a.officerId, d.now, "armed", `Issued ${spec.name}`);
      } else await log(d.tx, a.playerId, a.officerId, d.now, "armed", "Returned the weapon");
      await save(d, { weaponId: a.weaponId });
    });
  }
}

// ── Battles ──────────────────────────────────────────────────────────────────

const NO_LEAD: LeadEffect & { problem: string | null } = { fromAttributes: 0, fromWeapon: 0, fromQualifications: 0, total: 0, restMs: 0, problem: null };
/** What an officer adds when leading an attack, and why they may not lead one now. Read when the attack is launched, never again. */
export async function leadFor(q: DB | Tx, playerId: string, officer: CommanderAvatar, now: number): Promise<LeadEffect & { problem: string | null }> {
  if (!officersOn()) return NO_LEAD;
  const [[stored], [post], [player]] = await Promise.all([
    q.select().from(officerRecords).where(and(eq(officerRecords.officerId, officer.id), eq(officerRecords.playerId, playerId))),
    q.select({ duty: officerPosts.duty }).from(officerPosts).where(eq(officerPosts.officerId, officer.id)).limit(1),
    q.select({ weaponProfile: players.weaponProfile }).from(players).where(eq(players.id, playerId)),
  ]);
  const row = upToDate(stored ?? blank(officer.id, playerId), now);
  const problem = post ? `${officer.name} has a post as ${DUTIES[post.duty as Duty].title}. Relieve them first` : row.training ? `${officer.name} is at the Academy` : null;
  if (!officerEffectsOn()) return { ...NO_LEAD, problem };
  const w = player?.weaponProfile?.ownedWeapons?.find((x) => x.id === row.weaponId);
  return { ...leadEffect(ratingsOf(officer.tier, row.allocation as Allocation), row.quals as QualLevels, w ? weaponSpec(w.specId) ?? null : null), problem };
}

/** Whole defence levels the owner's posted officer adds to a territory or a subplot. */
export async function defenceFor(q: DB | Tx, target: { parcelId: string; ownerId: string | null } | { subParcelId: string; ownerId: string | null }): Promise<number> {
  if (!officerEffectsOn() || !target.ownerId) return 0;
  const [p] = await q.select({ effect: officerPosts.effect }).from(officerPosts)
    .where(and(eq(officerPosts.key, "parcelId" in target ? postKey("territory", target.parcelId) : postKey("garrison", "", target.subParcelId)), eq(officerPosts.playerId, target.ownerId)));
  return (p?.effect as Effect | undefined)?.defense ?? 0;
}
/** Both of the above for a forecast, so what the player is told is what the launch will use. */
export async function officerInputsFor(attacker: { id: string; commanders?: CommanderAvatar[] }, officerId: string | null | undefined, target: Parameters<typeof defenceFor>[1]) {
  if (!officersOn() || !db) return undefined;
  const officer = (attacker.commanders ?? []).find((o) => o.id === officerId);
  const [lead, defense] = await Promise.all([officer ? leadFor(db, attacker.id, officer, Date.now()) : NO_LEAD, defenceFor(db, target)]);
  return { attack: lead.total, problem: lead.problem, defense };
}
