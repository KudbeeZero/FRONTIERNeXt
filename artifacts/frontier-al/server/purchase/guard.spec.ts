import { describe, it, expect, afterEach, vi } from "vitest";
import express from "express";
import type { AddressInfo } from "node:net";
import { refuseWhenAtomic } from "./guard";

afterEach(() => vi.unstubAllEnvs());

async function post(): Promise<number> {
  const app = express();
  app.post("/api/actions/purchase", refuseWhenAtomic, (_req, res) => void res.json({ claimed: true }));
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const { port } = server.address() as AddressInfo;
  const { status } = await fetch(`http://127.0.0.1:${port}/api/actions/purchase`, { method: "POST" });
  server.close();
  return status;
}

describe("the older land purchase route", () => {
  it.each([["localnet", undefined], ["testnet", "true"]])(
    "is closed where land is sold atomically (%s)",
    async (network, atomic) => {
      vi.stubEnv("ALGORAND_NETWORK", network);
      vi.stubEnv("ATOMIC_PURCHASE", atomic ?? "");
      expect(await post()).toBe(409);
    },
  );

  it.each(["testnet", "mainnet"])("is left alone on today's %s setup", async (network) => {
    vi.stubEnv("ALGORAND_NETWORK", network);
    vi.stubEnv("ATOMIC_PURCHASE", "");
    expect(await post()).toBe(200);
  });
});
