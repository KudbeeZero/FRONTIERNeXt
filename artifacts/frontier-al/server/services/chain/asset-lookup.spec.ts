import { describe, it, expect, vi, afterEach } from "vitest";
import http from "node:http";
import type { AddressInfo } from "node:net";

afterEach(() => vi.unstubAllEnvs());

/** LocalNet has no indexer: the token's record has to come from the node. */
describe("lookupAssetParams on LocalNet", () => {
  it("asks the node, not an indexer", async () => {
    const asked: string[] = [];
    const node = http.createServer((req, res) => {
      asked.push(req.url!.split("?")[0]);
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ index: 7, params: { creator: "A".repeat(58), decimals: 6, total: 1000000000 } }));
    });
    await new Promise<void>((resolve) => node.listen(0, "127.0.0.1", resolve));
    vi.stubEnv("ALGORAND_NETWORK", "localnet");
    vi.stubEnv("ALGOD_URL", `http://127.0.0.1:${(node.address() as AddressInfo).port}`);
    vi.stubEnv("INDEXER_URL", "http://127.0.0.1:1");
    vi.resetModules();
    const { lookupAssetParams } = await import("./client");

    const params = await lookupAssetParams(7);
    expect(Number(params.total)).toBe(1000000000);
    expect(asked).toEqual(["/v2/assets/7"]);
    node.close();
  });
});
