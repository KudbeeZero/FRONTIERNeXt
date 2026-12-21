/**
 * Closing the duplicate-ASA gap for a commander mint retried from a stale
 * 'pending' row: before minting again, ask the chain whether an ASA for that
 * commander already exists, and refuse to mint when the chain cannot be checked.
 *
 * Pure logic with the chain lookup injected: no network, no keys.
 */
import { describe, expect, it, vi } from "vitest";
import {
  commanderAssetUrlSuffix,
  findCommanderAssetId,
  reconcileStaleCommanderMint,
} from "./commanderAsaLookup";

const CMD = "6f1d2c3a-1111-4222-8333-aaaaaaaaaaaa";
const OTHER = "9b8c7d6e-2222-4333-9444-bbbbbbbbbbbb";
const url = (id: string, base = "https://game.example") => `${base}/nft/metadata/commander/${id}#arc3`;

describe("findCommanderAssetId", () => {
  it("finds the asset whose metadata URL names this commander (algosdk v3 shape)", () => {
    const assets = [
      { index: 11n, params: { url: url(OTHER) } },
      { index: 22n, params: { url: url(CMD) } },
    ];
    expect(findCommanderAssetId(assets, CMD)).toBe(22);
  });

  it("finds it in the node's kebab-case shape and with a plain number index", () => {
    expect(findCommanderAssetId([{ index: 33, params: { url: url(CMD, "http://localhost:5000") } }], CMD)).toBe(33);
    expect(findCommanderAssetId([{ id: 44, params: { url: url(CMD) } }], CMD)).toBe(44);
  });

  it("does not match a different commander, even when ids share a prefix or suffix", () => {
    const longer = `x${CMD}`;
    expect(findCommanderAssetId([{ index: 1, params: { url: url(longer) } }], CMD)).toBeNull();
    expect(findCommanderAssetId([{ index: 2, params: { url: url(OTHER) } }], CMD)).toBeNull();
  });

  it("ignores assets with no params or no url, and returns null for an empty list", () => {
    expect(findCommanderAssetId([{ index: 1 }, { index: 2, params: {} }], CMD)).toBeNull();
    expect(findCommanderAssetId([], CMD)).toBeNull();
  });

  it("returns the oldest asset (lowest id) if a duplicate already exists", () => {
    const assets = [
      { index: 90, params: { url: url(CMD) } },
      { index: 40, params: { url: url(CMD) } },
    ];
    expect(findCommanderAssetId(assets, CMD)).toBe(40);
  });

  it("builds the suffix the mint writes into the ASA url", () => {
    expect(commanderAssetUrlSuffix(CMD)).toBe(`/nft/metadata/commander/${CMD}#arc3`);
  });
});

describe("reconcileStaleCommanderMint", () => {
  const found = [{ index: 22, params: { url: url(CMD) } }];

  it("recovers an ASA that already exists on chain, records it once, and does not mint", async () => {
    const record = vi.fn(async () => {});
    const out = await reconcileStaleCommanderMint(CMD, { listCreatedAssets: async () => found, recordRecovered: record });
    expect(out).toEqual({ kind: "recovered", assetId: 22 });
    expect(record).toHaveBeenCalledTimes(1);
    expect(record).toHaveBeenCalledWith(22);
  });

  it("clears the retry to mint only when the chain was checked and holds no ASA for this commander", async () => {
    const record = vi.fn(async () => {});
    const out = await reconcileStaleCommanderMint(CMD, {
      listCreatedAssets: async () => [{ index: 1, params: { url: url(OTHER) } }],
      recordRecovered: record,
    });
    expect(out).toEqual({ kind: "clear" });
    expect(record).not.toHaveBeenCalled();
  });

  it("refuses to clear the retry when the chain cannot be checked (fails closed)", async () => {
    const record = vi.fn(async () => {});
    const out = await reconcileStaleCommanderMint(CMD, {
      listCreatedAssets: async () => { throw new Error("indexer down"); },
      recordRecovered: record,
    });
    expect(out).toEqual({ kind: "unverified", reason: "indexer down" });
    expect(record).not.toHaveBeenCalled();
  });

  it("refuses to clear the retry when it found the ASA but could not record it", async () => {
    const out = await reconcileStaleCommanderMint(CMD, {
      listCreatedAssets: async () => found,
      recordRecovered: async () => { throw new Error("db write failed"); },
    });
    expect(out).toEqual({ kind: "unverified", reason: "db write failed" });
  });
});
