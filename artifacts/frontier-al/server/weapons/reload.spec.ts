/**
 * server/weapons/reload.spec.ts
 *
 * A fired weapon is out of action for its catalog `cooldownMs`.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { MemStorage } from "../storage/mem";
import { EngagementStore } from "./engagementStore";
import * as svc from "./service";
import { getWeapon, greatCircleKm } from "@shared/weapons";

const MISSILE = "msl_ballistic_1";
const CRUISE = "msl_cruise_1";
const RELOAD_MS = getWeapon(MISSILE)!.cooldownMs;

afterEach(() => vi.restoreAllMocks());

async function setup() {
  let now = Date.UTC(2030, 0, 1);
  vi.spyOn(Date, "now").mockImplementation(() => now);
  const storage = new MemStorage();
  await storage.initialize();
  const player = await storage.getOrCreatePlayerByAddress("R".repeat(58));
  player.ascend = 100_000;
  const [first, ...others] = (await storage.getGameState()).parcels;
  const near = others.find((p) => greatCircleKm(first, p) < 150)!;
  const source = (await storage.getParcel(first.id))!;
  source.ownerId = player.id;
  await svc.unlockWeapon(storage, player.id, MISSILE);
  await svc.unlockWeapon(storage, player.id, CRUISE);
  const store = new EngagementStore();
  const fire = (specId = MISSILE) =>
    svc.fireWeapon(storage, store, { playerId: player.id, specId, sourceParcelId: source.id, targetParcelId: near.id });
  return { player, fire, advance: (ms: number) => { now += ms; } };
}

describe("weapon reload", () => {
  it("won't fire the same weapon again until it has reloaded, and charges nothing", async () => {
    const { player, fire, advance } = await setup();
    await fire();
    const afterFirst = player.ascend;

    advance(RELOAD_MS - 1_000);
    await expect(fire()).rejects.toThrow(/is reloading — ready in 1s/);
    expect(player.ascend).toBe(afterFirst);
  });

  it("fires again once the reload time has passed", async () => {
    const { fire, advance } = await setup();
    await fire();
    advance(RELOAD_MS);
    await expect(fire()).resolves.toMatchObject({ weaponSpecId: MISSILE });
  });

  it("reloads each weapon separately", async () => {
    const { fire } = await setup();
    await fire();
    await expect(fire(CRUISE)).resolves.toMatchObject({ weaponSpecId: CRUISE });
  });

  it("lets only one of two simultaneous shots through", async () => {
    const { fire } = await setup();
    const results = await Promise.allSettled([fire(), fire()]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  });
});
