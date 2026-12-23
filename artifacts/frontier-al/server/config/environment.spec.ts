import { describe, it, expect } from "vitest";
import { devToolsEnabled, environmentErrors, isLocalRequest, publicChainError, starterEnabled } from "./environment";

const local = {
  APP_ENV: "local",
  NODE_ENV: "development",
  ALGORAND_NETWORK: "localnet",
  ALGOD_URL: "http://localhost:4001",
  DATABASE_URL: "postgresql://postgres:pw@127.0.0.1:5544/frontier",
  DEV_LOGIN_ENABLED: "true",
};

describe("environment separation", () => {
  it("accepts the local setup and allows dev tools there", () => {
    expect(environmentErrors(local)).toEqual([]);
    expect(devToolsEnabled(local)).toBe(true);
  });

  it("keeps admin dev tools off in the isolated Genesis preview safe mode", () => {
    expect(devToolsEnabled({ ...local, FRONTIER_GENESIS_PREVIEW_SAFE_MODE: "true" })).toBe(false);
  });

  it.each([
    ["production build", { NODE_ENV: "production" }],
    ["no APP_ENV", { APP_ENV: undefined }],
    ["testnet", { APP_ENV: "testnet", ALGORAND_NETWORK: "testnet" }],
    ["mainnet", { APP_ENV: "mainnet", ALGORAND_NETWORK: "mainnet" }],
    ["a remote database", { DATABASE_URL: "postgresql://u:p@db.example.com/frontier" }],
    ["a remote chain", { ALGOD_URL: "https://testnet-api.algonode.cloud" }],
  ])("never allows dev tools with %s", (_label, change) => {
    expect(devToolsEnabled({ ...local, ...change })).toBe(false);
  });

  it("refuses a local environment pointed at a public network or remote database", () => {
    expect(environmentErrors({ ...local, ALGORAND_NETWORK: "testnet" })).not.toEqual([]);
    expect(environmentErrors({ ...local, DATABASE_URL: "postgresql://u:p@db.example.com/frontier" })).not.toEqual([]);
  });

  it("refuses dev login, free purchases and local services on mainnet", () => {
    const errors = environmentErrors({
      ALGORAND_NETWORK: "mainnet",
      ALGOD_URL: "https://node.example.com",
      INDEXER_URL: "https://indexer.example.com",
      ASCEND_ASA_ID: "1",
      DEV_LOGIN_ENABLED: "true",
      FREE_PURCHASES: "true",
      DATABASE_URL: local.DATABASE_URL,
    });
    expect(errors).toHaveLength(3);
  });

  it("rejects an unknown chain name instead of allowing the client to fall back to TestNet", () => {
    expect(environmentErrors({ ALGORAND_NETWORK: "mainet" })).toContain(
      "ALGORAND_NETWORK must be localnet, testnet or mainnet",
    );
  });

  it("requires explicit MainNet endpoints and a pinned ASCEND asset ID", () => {
    const errors = environmentErrors({ ALGORAND_NETWORK: "mainnet" });
    expect(errors).toContain("MainNet requires ALGOD_URL to be set explicitly");
    expect(errors).toContain("MainNet requires INDEXER_URL to be set explicitly");
    expect(errors).toContain("MainNet requires ASCEND_ASA_ID to be pinned explicitly");
  });

  it("leaves today's TestNet deployment alone", () => {
    expect(
      environmentErrors({ ALGORAND_NETWORK: "testnet", DEV_LOGIN_ENABLED: "true", FREE_PURCHASES: "true" }),
    ).toEqual([]);
  });

  // Free starters stay local until public eligibility and abuse controls exist.
  it("offers free starter territories only on the local stack", () => {
    expect(starterEnabled(local)).toBe(true);
    expect(starterEnabled({ ALGORAND_NETWORK: "testnet" })).toBe(false);
    expect(starterEnabled({ APP_ENV: "testnet", ALGORAND_NETWORK: "testnet" })).toBe(false);
    expect(starterEnabled({ ...local, ECONOMY_MODE: "production" })).toBe(false);
    expect(starterEnabled({ ...local, NODE_ENV: "production" })).toBe(false);
  });

  // A private address is another machine as often as it is this one.
  it.each(["10.0.0.5", "172.23.147.21", "192.168.1.20"])(
    "treats a database or chain at %s as remote",
    (host) => {
      const database = { ...local, DATABASE_URL: `postgresql://u:p@${host}:5544/frontier` };
      const chain = { ...local, ALGOD_URL: `http://${host}:4001` };
      for (const env of [database, chain]) {
        expect(devToolsEnabled(env)).toBe(false);
        expect(environmentErrors(env)).not.toEqual([]);
      }
    },
  );

  it("refuses a public chain behind a local address", () => {
    expect(publicChainError("testnet-v1.0")).toMatch(/testnet/);
    expect(publicChainError("mainnet-v1.0")).toMatch(/mainnet/);
    expect(publicChainError("betanet-v1.0")).not.toBeNull();
    expect(publicChainError("frontierlocal-v1")).toBeNull();
    expect(publicChainError("dockernet-v1")).toBeNull();
  });

  it("serves dev controls only to a page and browser on this machine", () => {
    const own = { remoteAddress: "127.0.0.1", host: "localhost:5000", origin: "http://localhost:5000" };
    expect(isLocalRequest(own)).toBe(true);
    expect(isLocalRequest({ remoteAddress: "::1", host: "[::1]:5000" })).toBe(true);
    expect(isLocalRequest({ remoteAddress: "::ffff:127.0.0.1", host: "127.0.0.1:5000" })).toBe(true);
    expect(isLocalRequest({ ...own, remoteAddress: "192.168.1.20" })).toBe(false);
    expect(isLocalRequest({ ...own, host: "rebound.example.com" })).toBe(false);
    expect(isLocalRequest({ ...own, origin: "https://evil.example.com" })).toBe(false);
    expect(isLocalRequest({ ...own, origin: "null" })).toBe(false);
  });
});
