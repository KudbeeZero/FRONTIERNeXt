import { describe, it, expect, vi } from "vitest";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import WebSocket from "ws";
import type { GameState, LandParcel } from "@shared/schema";

vi.mock("./db", () => ({ getPoolStats: () => ({ errorCount: 0, totalCount: 0 }) }));
vi.mock("./services/chain/client", () => ({ getAlgodClient: () => { throw new Error("no chain in tests"); } }));

import { initWsServer, markDirty, useStateFeed } from "./wsServer";
import { StateFeed } from "./stateFeed";
import { signSession } from "./auth";

const plot = (n: number) => ({
  id: `p${n}`, plotId: n, lat: 0, lng: 0, biome: "plains", richness: 1, ownerId: null, ascendAccumulated: 0,
} as unknown as LandParcel);

describe("live updates", () => {
  it("greet with the current version and then send only what changed", async () => {
    let db = {
      parcels: [plot(1), plot(2), plot(3)], players: [], battles: [], events: [], lastUpdateTs: 1,
    } as unknown as GameState;
    useStateFeed(new StateFeed(async () => structuredClone(db), 60_000));
    const server = createServer();
    const wss = initWsServer(server);
    await new Promise<void>((done) => server.listen(0, done));
    const got: any[] = [];
    const socket = new WebSocket(`ws://127.0.0.1:${(server.address() as AddressInfo).port}/ws?token=${signSession({ playerId: "x", address: "TEST" })}`);
    socket.on("message", (data) => {
      const message = JSON.parse(String(data));
      if (message.type !== "time_sync") got.push(message);
    });
    try {
      await vi.waitFor(() => expect(got.map((m) => m.type)).toEqual(["sync_hello"]));
      db = { ...db, parcels: [plot(1), { ...plot(2), ownerId: "x" }, plot(3)] };
      markDirty();
      await vi.waitFor(() => expect(got).toHaveLength(2), { timeout: 4_000 });
      expect(got[1].type).toBe("game_state_delta");
      expect(got[1].delta.parcels.map((p: LandParcel) => p.id)).toEqual(["p2"]);
      expect(got[1].delta.from).toBe(got[0].version);
    } finally {
      socket.close();
      wss.close();
      server.close();
    }
  }, 10_000);
});
