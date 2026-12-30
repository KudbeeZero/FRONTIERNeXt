import { afterAll, beforeAll, describe, expect, it } from "vitest";
import express from "express";
import type { Server } from "node:http";
import { registerLookupRoutes } from "./lookupRoutes";

const bob = { id: "b", isAI: false, iron: 90, fuel: 80, crystal: 70, ascend: 60, testnetProgress: [] } as never;
const plot = { id: "p", ownerId: "b", ironStored: 9, fuelStored: 8, crystalStored: 7, ascendAccumulated: 6, ascendPerDay: 5 } as never;

describe("single-record lookups", () => {
  let server: Server, base: string;
  beforeAll(async () => {
    const app = express();
    registerLookupRoutes(app, { getParcel: async () => plot, getPlayer: async () => bob, enterByAddress: async () => ({ player: bob, welcomeBonus: false }) }, (req) => (req.headers["x-viewer"] as string) ?? null);
    await new Promise<void>((done) => { server = app.listen(0, "127.0.0.1", () => done()); });
    base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  });
  afterAll(() => new Promise<void>((done) => { server.close(() => done()); }));
  const get = async (path: string, viewer?: string) => (await fetch(base + path, { headers: viewer ? { "x-viewer": viewer } : {} })).json();

  it.each(["/api/game/player/b", "/api/game/player-by-address/ADDR"])("%s shows balances to the owner only", async (path) => {
    expect(await get(path, "b")).toMatchObject({ iron: 90, fuel: 80, crystal: 70, ascend: 60 });
    for (const viewer of ["a", undefined]) expect(await get(path, viewer)).toMatchObject({ id: "b", iron: 0, fuel: 0, crystal: 0, ascend: 0 });
  });

  it("shows a plot's stores to its owner only, and the plot itself to everyone", async () => {
    expect(await get("/api/game/parcel/p", "b")).toMatchObject({ ironStored: 9, ascendPerDay: 5 });
    for (const viewer of ["a", undefined]) expect(await get("/api/game/parcel/p", viewer)).toMatchObject({ id: "p", ownerId: "b", ironStored: 0, fuelStored: 0, crystalStored: 0, ascendPerDay: 0 });
  });
});
