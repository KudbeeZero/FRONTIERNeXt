/**
 * Duplicate-ASA guard for a commander mint retried from a stale 'pending' row.
 *
 * The retry route marks a mint 'pending' and runs it in the server process. If
 * that process dies after the chain confirmed the ASA but before the database
 * row was written, a later retry from the stale 'pending' row would create a
 * second ASA. So before minting again we ask the chain whether an ASA for this
 * commander already exists, and we refuse to mint when the chain cannot be
 * checked. Pure logic with the lookup injected; no client imports.
 */

export interface CreatedAssetLike {
  index?: number | bigint | string;
  id?: number | bigint | string;
  params?: { url?: string } | null;
}

export type StaleMintOutcome =
  /** An ASA for this commander already exists on chain and was recorded: do not mint. */
  | { kind: "recovered"; assetId: number }
  /** The chain was checked and holds no ASA for this commander: safe to mint. */
  | { kind: "clear" }
  /** The chain could not be checked (or the find could not be recorded): do not mint. */
  | { kind: "unverified"; reason: string };

/** What the mint writes at the end of every commander ASA's metadata URL. */
export function commanderAssetUrlSuffix(commanderId: string): string {
  return `/nft/metadata/commander/${commanderId}#arc3`;
}

/**
 * The ASA created for this commander, or null. Matches the exact URL path
 * segment, so one commander id never matches another that contains it. If a
 * duplicate already exists, the oldest (lowest id) is returned.
 */
export function findCommanderAssetId(assets: CreatedAssetLike[], commanderId: string): number | null {
  const suffix = commanderAssetUrlSuffix(commanderId);
  let best: number | null = null;
  for (const asset of assets) {
    const url = asset?.params?.url;
    if (typeof url !== "string" || !url.endsWith(suffix)) continue;
    const id = Number(asset.index ?? asset.id);
    if (!Number.isSafeInteger(id) || id <= 0) continue;
    if (best === null || id < best) best = id;
  }
  return best;
}

/**
 * Decide whether a retry from a stale 'pending' row may mint.
 * - recovered: the ASA exists; `recordRecovered` stored it; the caller reports it as minted.
 * - clear:     the chain was checked and holds none; the caller may mint.
 * - unverified: anything else; the caller must not mint (fails closed).
 */
export async function reconcileStaleCommanderMint(
  commanderId: string,
  deps: {
    listCreatedAssets: () => Promise<CreatedAssetLike[]>;
    recordRecovered: (assetId: number) => Promise<void>;
  },
): Promise<StaleMintOutcome> {
  try {
    const assetId = findCommanderAssetId(await deps.listCreatedAssets(), commanderId);
    if (assetId === null) return { kind: "clear" };
    await deps.recordRecovered(assetId);
    return { kind: "recovered", assetId };
  } catch (error) {
    return { kind: "unverified", reason: error instanceof Error ? error.message : String(error) };
  }
}
