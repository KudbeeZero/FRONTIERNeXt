/**
 * server/services/chain/plotAssetLookup.spec.ts
 *
 * Duplicate-ASA guard for plot mints. Pure logic: the chain listing is injected.
 * Covers the matching rules (exact plot id, exact name, oldest wins) and the
 * fail-closed decision (a chain error is never read as "no ASA").
 */
import { describe, it, expect } from "vitest";
import {
  findPlotAssetId,
  checkPlotMintExists,
  plotAssetUrlSuffix,
  plotAssetName,
} from "./plotAssetLookup";
import type { CreatedAssetLike } from "./commanderAsaLookup";

const plotAsset = (index: number, plotId: number, url = `https://game.example.com/nft/metadata/${plotId}#arc3`) => ({
  index,
  params: { name: plotAssetName(plotId), unitName: "PLOT", url },
});

describe("plotAssetUrlSuffix / plotAssetName", () => {
  it("match what mintLandNft writes", () => {
    expect(plotAssetName(7)).toBe("Frontier Plot #7");
    expect(plotAssetUrlSuffix(7)).toBe("/nft/metadata/7#arc3");
  });
});

describe("findPlotAssetId", () => {
  it("finds the ASA for the plot by name and metadata URL", () => {
    expect(findPlotAssetId([plotAsset(500, 42)], 42)).toBe(500);
  });

  it("does not match plot 1 against plot 11 (exact path segment)", () => {
    expect(findPlotAssetId([plotAsset(600, 11)], 1)).toBeNull();
  });

  it("ignores an asset whose name does not match the plot", () => {
    const wrongName = { index: 700, params: { name: "Frontier Plot #9", url: "https://x/nft/metadata/42#arc3" } };
    expect(findPlotAssetId([wrongName], 42)).toBeNull();
  });

  it("ignores an asset with no metadata URL", () => {
    const noUrl = { index: 701, params: { name: "Frontier Plot #42" } } as unknown as CreatedAssetLike;
    expect(findPlotAssetId([noUrl], 42)).toBeNull();
  });

  it("returns the oldest (lowest id) when a duplicate already exists", () => {
    expect(findPlotAssetId([plotAsset(900, 42), plotAsset(850, 42)], 42)).toBe(850);
  });

  it("returns null for an empty listing", () => {
    expect(findPlotAssetId([], 42)).toBeNull();
  });
});

describe("checkPlotMintExists", () => {
  it("reports exists with the ASA id when the chain already holds it", async () => {
    const check = await checkPlotMintExists(42, async () => [plotAsset(500, 42)]);
    expect(check).toEqual({ kind: "exists", assetId: 500 });
  });

  it("reports clear when the chain was checked and holds no ASA for the plot", async () => {
    const check = await checkPlotMintExists(42, async () => [plotAsset(600, 11)]);
    expect(check).toEqual({ kind: "clear" });
  });

  it("fails closed: a chain error is unverified, never clear", async () => {
    const check = await checkPlotMintExists(42, async () => {
      throw new Error("indexer unreachable");
    });
    expect(check.kind).toBe("unverified");
    expect((check as { reason: string }).reason).toContain("indexer unreachable");
  });
});
