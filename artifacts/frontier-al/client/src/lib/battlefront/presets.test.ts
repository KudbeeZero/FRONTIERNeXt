import { describe, expect, it } from "vitest";
import { findForce, type Order } from "./presets";

/** A stand-in for the server: wins every roll once troops and extras reach a total. */
const server = (need: number, asked: Order[] = []) => async (o: Order) => {
  asked.push(o);
  return { rolls: 21, wins: o.troops * 41 + o.iron * 0.5 + o.fuel * 0.8 >= need ? 21 : o.troops * 41 >= need / 2 ? 11 : 0 };
};
const limits = { maxTroops: 10, spareIron: 1_000, spareFuel: 500 };

describe("force presets", () => {
  it("finds the fewest troops that win on every roll", async () => {
    expect(await findForce(server(200), limits, 21)).toEqual({ troops: 5, iron: 0, fuel: 0 });
  });
  it("adds extra stores only when every troop is not enough", async () => {
    const order = await findForce(server(600), limits, 21);
    expect(order!.troops).toBe(10);
    expect(order!.iron * 0.5 + order!.fuel * 0.8).toBeGreaterThanOrEqual(190);
  });
  it("says so when nothing the player holds is enough", async () => {
    expect(await findForce(server(10_000), limits, 21)).toBeNull();
    expect(await findForce(server(200), { ...limits, maxTroops: 0 }, 21)).toBeNull();
  });
  it("asks the server a handful of times, not once per possible order", async () => {
    const asked: Order[] = [];
    await findForce(server(600, asked), limits, 21);
    expect(asked.length).toBeLessThanOrEqual(9);
  });
});
