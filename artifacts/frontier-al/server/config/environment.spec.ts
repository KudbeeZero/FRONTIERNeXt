import { describe, it, expect } from "vitest";
import { devToolsEnabled, environmentErrors } from "./environment";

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
      DEV_LOGIN_ENABLED: "true",
      FREE_PURCHASES: "true",
      DATABASE_URL: local.DATABASE_URL,
    });
    expect(errors).toHaveLength(3);
  });

  it("leaves today's TestNet deployment alone", () => {
    expect(
      environmentErrors({ ALGORAND_NETWORK: "testnet", DEV_LOGIN_ENABLED: "true", FREE_PURCHASES: "true" }),
    ).toEqual([]);
  });
});
