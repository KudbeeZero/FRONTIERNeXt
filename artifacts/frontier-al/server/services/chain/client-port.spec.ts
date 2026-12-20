import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/** A node on this machine listens on its own port (LocalNet: 4001). */
describe("chain client with a port in ALGOD_URL", () => {
  const paths: string[] = [];
  const node = createServer((req, res) => {
    paths.push(req.url ?? "");
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ "last-round": 7 }));
  });

  beforeAll(async () => {
    await new Promise<void>((resolve) => node.listen(0, "127.0.0.1", resolve));
    vi.stubEnv("ALGOD_URL", `http://127.0.0.1:${(node.address() as AddressInfo).port}`);
    vi.resetModules();
  });

  afterAll(() => {
    vi.unstubAllEnvs();
    node.close();
  });

  it("sends requests to that port", async () => {
    const { getAlgodClient } = await import("./client");
    await getAlgodClient().status().do();
    expect(paths).toContain("/v2/status");
  });
});
