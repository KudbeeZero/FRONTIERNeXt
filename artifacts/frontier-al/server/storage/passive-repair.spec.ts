/**
 * server/storage/passive-repair.spec.ts
 *
 * Passive influence repair on damaged, player-owned plots:
 *   - runs on the game tick whether or not any battle is due,
 *   - restores `influenceRepairRate` points per day, however often it is ticked,
 *   - never counts time from before the previous tick (no catch-up jumps),
 *   - stops at 100 and leaves unowned and AI plots alone.
 *
 * Runs against MemStorage with a faked clock.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { MemStorage } from "./mem";
import { passiveRepairPoints } from "./game-rules";
import type { LandParcel } from "@shared/schema";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

const storage = new MemStorage();
const taken = new Set<string>();

/** A parcel owned by `ownerType`, damaged, and last mined long ago. */
async function damagedParcel(ownerType: "player" | "ai" | null, influence: number): Promise<LandParcel> {
  const state = await storage.getGameState();
  const found = state.parcels.find((p) => !p.ownerId && !p.activeBattleId && !taken.has(p.id));
  if (!found) throw new Error("no free parcel");
  taken.add(found.id);
  const parcel = (await storage.getParcel(found.id))!;
  parcel.ownerType = ownerType;
  parcel.ownerId = ownerType ? "someone" : null;
  parcel.influence = influence;
  parcel.influenceRepairRate = 2;
  parcel.lastMineTs = Date.now() - 30 * DAY;
  parcel.lastAscendClaimTs = Date.now() - 30 * DAY;
  return parcel;
}

/** Start each case on its own day, at 01:00 UTC, with the repair clock set there. */
let day = 0;
async function startClock(): Promise<number> {
  day += 10;
  const start = Date.UTC(2030, 0, 1, 1, 0, 0) + day * DAY;
  vi.setSystemTime(start);
  await storage.resolveBattles();
  return start;
}

async function tickAt(ts: number): Promise<void> {
  vi.setSystemTime(ts);
  await storage.resolveBattles();
}

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(Date.UTC(2030, 0, 1));
  await storage.initialize();
}, 60_000);

afterAll(() => {
  vi.useRealTimers();
});

describe("passive influence repair", () => {
  it("heals a damaged plot when no battle is due", async () => {
    const start = await startClock();
    const parcel = await damagedParcel("player", 50);

    await tickAt(start + DAY);

    expect(parcel.influence).toBe(52);
  });

  it("restores the same amount however often it is ticked", async () => {
    const start = await startClock();
    const parcel = await damagedParcel("player", 50);

    for (let h = 1; h <= 48; h++) await tickAt(start + h * HOUR);

    expect(parcel.influence).toBe(54);
  });

  it("does not heal for time that passed before the damage", async () => {
    const start = await startClock();
    const parcel = await damagedParcel("player", 50);

    await tickAt(start + 5 * 60_000);

    expect(parcel.influence).toBe(50);
  });

  it("stops at 100 and leaves unowned and AI plots alone", async () => {
    const start = await startClock();
    const nearlyWhole = await damagedParcel("player", 99);
    const unowned = await damagedParcel(null, 50);
    const factionHeld = await damagedParcel("ai", 50);

    await tickAt(start + 3 * DAY);

    expect(nearlyWhole.influence).toBe(100);
    expect(unowned.influence).toBe(50);
    expect(factionHeld.influence).toBe(50);
  });
});

describe("passiveRepairPoints", () => {
  const from = Date.UTC(2030, 0, 1, 1);

  it("adds up to the daily rate across any split of the day", () => {
    let total = 0;
    for (let h = 0; h < 24; h++) total += passiveRepairPoints(7, from + h * HOUR, from + (h + 1) * HOUR);
    expect(total).toBe(7);
  });

  it("returns nothing for a zero rate or a clock that did not advance", () => {
    expect(passiveRepairPoints(0, from, from + DAY)).toBe(0);
    expect(passiveRepairPoints(2, from, from)).toBe(0);
    expect(passiveRepairPoints(2, from, from - DAY)).toBe(0);
  });
});
