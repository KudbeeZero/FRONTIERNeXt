/**
 * Duplicate-ASA guard for plot mints.
 *
 * mintLandNft creates the plot ASA, waits for confirmation, and only then do the
 * callers write the database. If anything fails in between (a slow confirmation,
 * a failed DB write, a crash), the row is left without an assetId and the next
 * attempt would create a second ASA for the same plot. So before creating one,
 * mintLandNft asks the chain whether this plot already has an ASA.
 *
 * This module is pure: the chain listing is injected. It fails closed: a chain
 * error is reported as "unverified", never as "clear".
 */
import type { CreatedAssetLike } from "./commanderAsaLookup";

export type PlotMintCheck =
  /** The chain already holds this plot's ASA: do not create another. */
  | { kind: "exists"; assetId: number }
  /** The chain was checked and holds no ASA for this plot: safe to create one. */
  | { kind: "clear" }
  /** The chain could not be checked: do not create anything. */
  | { kind: "unverified"; reason: string };

/** The ASA name mintLandNft writes for a plot. */
export function plotAssetName(plotId: number | string): string {
  return `Frontier Plot #${plotId}`;
}

/** The metadata URL suffix mintLandNft writes (the base URL varies per host). */
export function plotAssetUrlSuffix(plotId: number | string): string {
  return `/nft/metadata/${plotId}#arc3`;
}

/**
 * The ASA created for this plot, or null. Requires the exact name and the exact
 * URL path segment, so plot 1 never matches plot 11. If a duplicate already
 * exists, the oldest (lowest id) is returned.
 */
export function findPlotAssetId(assets: CreatedAssetLike[], plotId: number | string): number | null {
  const name = plotAssetName(plotId);
  const suffix = plotAssetUrlSuffix(plotId);
  let best: number | null = null;
  for (const asset of assets) {
    const params = (asset as { params?: { name?: unknown; url?: unknown } } | null)?.params;
    if (params?.name !== name) continue;
    const url = params?.url;
    if (typeof url !== "string" || !url.endsWith(suffix)) continue;
    const id = Number(asset.index ?? asset.id);
    if (!Number.isSafeInteger(id) || id <= 0) continue;
    if (best === null || id < best) best = id;
  }
  return best;
}

/**
 * Decide whether a plot mint may create an ASA.
 * - exists:     the ASA is already on chain; the caller must reuse it.
 * - clear:      the chain was checked and holds none; the caller may create one.
 * - unverified: the lookup failed; the caller must not create anything.
 */
export async function checkPlotMintExists(
  plotId: number | string,
  listCreatedAssets: () => Promise<CreatedAssetLike[]>,
): Promise<PlotMintCheck> {
  try {
    const assetId = findPlotAssetId(await listCreatedAssets(), plotId);
    if (assetId === null) return { kind: "clear" };
    return { kind: "exists", assetId };
  } catch (error) {
    return { kind: "unverified", reason: error instanceof Error ? error.message : String(error) };
  }
}
