/**
 * Frontier's side, using only the game's own pure rules. The game stores a base after every event, so a read is one
 * settle() from the stored row (`reconstruct`). Replaying a timeline (`replay`) is event processing, timed separately.
 * Build costs are not charged here: the inventory is a player balance outside settlement.
 */
import { collectStock, settle, startBuild, TERRITORY_RESOURCES, emptyStock, type BaseState, type Stock } from "@shared/territory";
import { rollBaseRewards } from "@shared/baseRewards";
import { rng, type TerritoryCase } from "./workload";

export const reconstruct = (c: TerritoryCase): BaseState => settle(c.start, c.terrain, c.targetMs);

export interface ReplayResult {
  state: BaseState;
  collected: Stock;
  rewards: { rolls: number; lootBoxes: number; minerals: Record<string, number> };
  history: string[];
  settleCalls: number;
  duplicates: number;
  rejected: number;
}

const PLENTY: Stock = { iron: 1e9, fuel: 1e9, crystal: 1e9, food: 1e9, research: 1e9 };

export function replay(c: TerritoryCase, opts: { restartAfter?: number } = {}): ReplayResult {
  let state = c.start;
  const collected = emptyStock();
  const rewards: ReplayResult["rewards"] = { rolls: 0, lootBoxes: 0, minerals: {} };
  const history: string[] = [];
  const applied = new Set<string>();
  let settleCalls = 0, duplicates = 0, rejected = 0, done = 0;
  // Seeded by the case, drawn only on a paying collection, so a replay pays the same.
  const draw = rng([...c.caseId].reduce((h, ch) => (Math.imul(h, 31) + ch.charCodeAt(0)) >>> 0, 7));
  for (const e of c.events) {
    if (applied.has(e.id)) { duplicates++; continue; }
    applied.add(e.id);
    // A restart keeps only what the game stores: the row, serialised.
    if (done === opts.restartAfter) state = JSON.parse(JSON.stringify(state)) as BaseState;
    done++;
    state = settle(state, c.terrain, e.atMs);
    settleCalls++;
    if (e.kind === "build") {
      const level = (state.buildings[e.building] ?? 0) + 1;
      const started = startBuild(state, e.building, level, PLENTY, e.atMs);
      if (!started.ok) { rejected++; continue; }
      state = started.state;
      history.push(`${e.atMs} build ${e.building} ${level}`);
    } else {
      const { state: after, moved } = collectStock(state);
      const paid = rollBaseRewards({ progress: after.rewardProgress ?? 0, biome: c.terrain.biome, moved, rng: draw });
      state = { ...after, rewardProgress: paid.progressLeft };
      for (const r of TERRITORY_RESOURCES) collected[r] += moved[r];
      rewards.rolls += paid.grant.rolls;
      rewards.lootBoxes += paid.grant.lootBoxes;
      for (const [m, n] of Object.entries(paid.grant.minerals)) rewards.minerals[m] = (rewards.minerals[m] ?? 0) + (n as number);
      history.push(`${e.atMs} collect ${TERRITORY_RESOURCES.map((r) => moved[r]).join(",")} rolls ${paid.grant.rolls}`);
    }
  }
  state = settle(state, c.terrain, c.targetMs);
  return { state, collected, rewards, history, settleCalls: settleCalls + 1, duplicates, rejected };
}

export type DiffClass = "exact" | "representation" | "divergence";
/** A float difference this small, relative to the value, is representation; anything else is a rule difference. */
const REPRESENTATION = 1e-9;

export function compareRuns(a: ReplayResult, b: ReplayResult): { class: DiffClass; paths: string[] } {
  const paths: string[] = [];
  let diverged = false;
  const num = (path: string, x: number, y: number) => {
    if (x === y) return;
    paths.push(path);
    if (Math.abs(x - y) > REPRESENTATION * Math.max(1, Math.abs(x))) diverged = true;
  };
  const same = (path: string, x: unknown, y: unknown) => {
    if (JSON.stringify(x) !== JSON.stringify(y)) { paths.push(path); diverged = true; }
  };
  for (const r of TERRITORY_RESOURCES) { num(`stock.${r}`, a.state.stock[r], b.state.stock[r]); same(`collected.${r}`, a.collected[r], b.collected[r]); }
  num("rewardProgress", a.state.rewardProgress ?? 0, b.state.rewardProgress ?? 0);
  same("buildings", a.state.buildings, b.state.buildings);
  same("construction", a.state.construction, b.state.construction);
  same("accruedAt", a.state.accruedAt, b.state.accruedAt);
  same("rewards", a.rewards, b.rewards);
  same("history", a.history, b.history);
  return { class: diverged ? "divergence" : paths.length ? "representation" : "exact", paths };
}
