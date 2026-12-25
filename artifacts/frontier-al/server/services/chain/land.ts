/**
 * server/services/chain/land.ts
 *
 * FRONTIER Land NFT (Plot ASA) mint and transfer service.
 *
 * Custodian mode: A freshly-minted ASA can never be received by the buyer
 * immediately — they would have had to opt-in before the ASA existed, which
 * is impossible.  The NFT is therefore always held by the admin (custodian)
 * address after minting.  The buyer calls POST /api/nft/deliver/:plotId after
 * opting in (zero-amount self-transfer of the specific ASA) to receive it.
 *
 * DB columns required (handled by caller, not this module):
 *   plot_nfts.asset_id           — on-chain ASA ID
 *   plot_nfts.minted_to_address  — current on-chain holder (admin until delivery)
 *
 * No UI imports. No route logic. No game state.
 */

import algosdk from "algosdk";
import { getAlgodClient, getAdminAccount, getNetwork, getIndexerClient } from "./client";
import { attemptNftDelivery } from "./delivery";
import { checkPlotMintExists, plotAssetName, type PlotMintCheck } from "./plotAssetLookup";
import { ChainUnverifiedError } from "./chainErrors";
import { withChainDeadline, CHAIN_CONFIRM_TIMEOUT_MS } from "./chainDeadline";
import { inspectTransactionWindow } from "./transactionObservation";
import {
  createMemoryMintOperationStore,
  resolveLiveOperation,
  type MintOperationStore,
  type SettleDeps,
} from "./plotMintOperations";
import type { CreatedAssetLike } from "./commanderAsaLookup";
import type { MintLandParams, TransferLandParams, MintResult, AssetId } from "./types";

/**
 * How long the plot ASA lookup waits for a lagging indexer to reach algod's round. The total wait
 * (attempts x delay) stays well inside the 30 s chain deadline that wraps every lookup.
 */
let indexerFreshness = { attempts: 5, delayMs: 1500 };

/** Test seam: shorten the freshness wait. */
export function setIndexerFreshness(next: { attempts: number; delayMs: number }): void {
  indexerFreshness = { ...next };
}

class IndexerBehindError extends Error {
  constructor(indexerRound: bigint | undefined, algodRound: bigint) {
    super(`indexer has not reached algod round ${algodRound} (indexer round ${indexerRound ?? "unknown"})`);
    this.name = "IndexerBehindError";
  }
}

function roundOf(value: unknown): bigint | undefined {
  if (typeof value === "bigint") return value;
  if (typeof value === "number" && Number.isFinite(value)) return BigInt(value);
  return undefined;
}

/**
 * The PLOT ASAs the admin has created, for the duplicate-ASA check and the refund decision.
 *
 * LocalNet: algod's account listing (small accounts, and LocalNet may run without an indexer).
 *
 * Other networks: the indexer, narrowed to the PLOT unit and the exact plot name, and trusted only
 * when it is fresh. algod's last round L is read first; every indexer page must report a
 * `currentRound` of at least L, so any create confirmed by round L is in the answer. A lagging
 * indexer is waited for (indexerFreshness); if it does not catch up, or a page has no round, this
 * throws and callers treat the plot as unverified (neither create nor refund). A create confirmed
 * after L is a concurrent create, which the per-plot lock and the durable operation record cover.
 *
 * History. Independent review at f11424c, concern 1: the indexer alone was trusted off LocalNet,
 * so an indexer that had not yet indexed a confirmed create read as "clear". 63bd851 fixed that by
 * reading algod's whole created-asset list; review 63bd851, concern d: that response grows with
 * every plot minted and algod refuses accounts above MaxAPIResourcesPerAccount, which would hold
 * every mint and refund decision. The round check keeps the guarantee at a constant cost.
 */
async function listAdminPlotAssets(plotId: number): Promise<CreatedAssetLike[]> {
  const admin = getAdminAccount().addr.toString();
  if (getNetwork() === "localnet") {
    const info: any = await getAlgodClient().accountInformation(admin).do();
    return info["created-assets"] ?? info.createdAssets ?? [];
  }
  const algodRound = roundOf((await getAlgodClient().status().do() as any).lastRound);
  if (algodRound === undefined) throw new Error("algod status has no last round");

  let lastSeen: bigint | undefined;
  for (let attempt = 1; attempt <= indexerFreshness.attempts; attempt++) {
    const found: CreatedAssetLike[] = [];
    let fresh = true;
    let next: string | undefined;
    do {
      let query = getIndexerClient()
        .searchForAssets()
        .creator(admin)
        .unit("PLOT")
        .name(plotAssetName(plotId))
        .limit(1000);
      if (next) query = query.nextToken(next);
      const page: any = await query.do();
      lastSeen = roundOf(page.currentRound ?? page["current-round"]);
      if (lastSeen === undefined || lastSeen < algodRound) { fresh = false; break; }
      found.push(...(page.assets ?? []));
      next = page["next-token"] ?? page.nextToken ?? undefined;
    } while (next);
    if (fresh) return found;
    if (attempt < indexerFreshness.attempts) {
      await new Promise(resolve => setTimeout(resolve, indexerFreshness.delayMs));
    }
  }
  throw new IndexerBehindError(lastSeen, algodRound);
}

// ── Mint ──────────────────────────────────────────────────────────────────────

/**
 * Serialise mints for one plot inside this process. Two callers (the purchase
 * route and the retry worker) both check then create; without a lock both can see
 * "no ASA" before either creates one (independent review, finding 3). Cross-process
 * and restart-safe coordination is a separate, durable change.
 */
const plotMintLocks = new Map<number, Promise<void>>();

export async function withPlotMintLock<T>(plotId: number, fn: () => Promise<T>): Promise<T> {
  const previous = plotMintLocks.get(plotId) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => (release = resolve));
  const tail = previous.then(() => current);
  plotMintLocks.set(plotId, tail);
  await previous;
  try {
    return await fn();
  } finally {
    release();
    if (plotMintLocks.get(plotId) === tail) plotMintLocks.delete(plotId);
  }
}

/**
 * Who holds this single-supply ASA right now, read from the chain: the admin account when it
 * still holds it, otherwise the sole holder the indexer reports. Undefined when it cannot be
 * verified; callers then hold, and never assume custody.
 */
async function verifyAssetHolder(assetId: number): Promise<string | undefined> {
  const admin = getAdminAccount().addr.toString();
  try {
    const info: any = await withChainDeadline("asset holding lookup", () =>
      getAlgodClient().accountAssetInformation(admin, assetId).do());
    const amount = BigInt(info.assetHolding?.amount ?? info["asset-holding"]?.amount ?? 0);
    if (amount > BigInt(0)) return admin;
  } catch { /* the admin has no holding record for this asset: look for the holder elsewhere */ }

  if (getNetwork() !== "localnet") {
    try {
      const result: any = await withChainDeadline("asset balances lookup", () =>
        getIndexerClient().lookupAssetBalances(assetId).currencyGreaterThan(0).limit(2).do());
      const balances: { address: string }[] = result.balances ?? [];
      if (balances.length === 1) {
        // algod just said the admin holds none. An indexer that still shows the admin is stale:
        // that conflict is not a holder.
        return balances[0].address === admin ? undefined : balances[0].address;
      }
    } catch { /* unknown */ }
  }
  return undefined;
}

/**
 * The store for durable mint operations. The default is process-local; the server wires
 * the database store at startup (server/index.ts) so operations survive restarts and are
 * shared across processes.
 */
let mintStore: MintOperationStore = createMemoryMintOperationStore();

export function setMintOperationStore(store: MintOperationStore): void {
  mintStore = store;
}

/**
 * The created asset id for a confirmed create transaction, or null when it cannot be read yet.
 * Sources, in order: algod's recent-transaction record, the indexer (where one exists), then
 * the exact name-and-URL listing. A null answer means "wait", never "mint again".
 */
async function resolveCreatedAssetId(txId: string, plotId: number): Promise<number | null> {
  try {
    const info: any = await withChainDeadline("create transaction lookup", () =>
      getAlgodClient().pendingTransactionInformation(txId).do());
    const index = Number(info.assetIndex ?? info["asset-index"] ?? 0);
    if (index > 0) return index;
  } catch { /* fall through to the next source */ }

  if (getNetwork() !== "localnet") {
    try {
      const result: any = await withChainDeadline("create transaction indexer lookup", () =>
        getIndexerClient().lookupTransactionByID(txId).do());
      const txn = result.transaction ?? result;
      const index = Number(txn["created-asset-index"] ?? txn.createdAssetIndex ?? 0);
      if (index > 0) return index;
    } catch { /* fall through */ }
  }

  try {
    const check = await checkPlotMintExists(plotId, () =>
      withChainDeadline("plot ASA lookup", () => listAdminPlotAssets(plotId)));
    if (check.kind === "exists") return check.assetId;
  } catch { /* unknown */ }
  return null;
}

function settleDeps(store: MintOperationStore): SettleDeps {
  return {
    store,
    inspectTransaction: (txId, firstValid, lastValid) =>
      withChainDeadline("create transaction inspection", () => inspectTransactionWindow(txId, firstValid, lastValid), 120_000),
    resolveAssetId: resolveCreatedAssetId,
    now: () => Date.now(),
  };
}

/** Ask the chain whether this plot already has an ASA, without creating one. */
export async function reconcilePlotAsset(
  plotId: number,
): Promise<PlotMintCheck & { holder?: string; custody?: boolean }> {
  // A live durable operation outranks the indexer listing: a submitted create that has not yet
  // been settled means the outcome is unknown, however empty the indexer looks.
  let live;
  try {
    live = await mintStore.findLive(plotId);
  } catch (error) {
    return { kind: "unverified", reason: `could not read the mint operation: ${error instanceof Error ? error.message : String(error)}` };
  }
  if (live) {
    let decision;
    try {
      decision = await resolveLiveOperation(live, settleDeps(mintStore));
    } catch (error) {
      return { kind: "unverified", reason: `could not settle the mint operation: ${error instanceof Error ? error.message : String(error)}` };
    }
    if (decision.kind === "wait") return { kind: "unverified", reason: decision.reason };
    if (decision.kind === "exists") {
      const holder = await verifyAssetHolder(decision.assetId);
      return { kind: "exists", assetId: decision.assetId, holder, custody: holder !== undefined && holder === getAdminAccount().addr.toString() };
    }
    // proceed: that operation definitely did not create an ASA; fall through to the listing.
  }

  const check = await checkPlotMintExists(plotId, () =>
    withChainDeadline("plot ASA lookup", () => listAdminPlotAssets(plotId)),
  );
  if (check.kind !== "exists") return check;
  // The holder is read from the chain, never assumed: the asset may already have been delivered.
  const holder = await verifyAssetHolder(check.assetId);
  return { ...check, holder, custody: holder !== undefined && holder === getAdminAccount().addr.toString() };
}

/**
 * Mint a FRONTIER Plot NFT (1-of-1 Algorand ASA), serialised per plot.
 *
 * The NFT is always held in admin custody after creation. Idempotency: callers
 * check the DB first; this function checks the chain before creating.
 */
export async function mintLandNft(params: MintLandParams): Promise<MintResult> {
  return withPlotMintLock(params.plotId, () => mintLandNftUnlocked(params));
}

async function mintLandNftUnlocked(params: MintLandParams): Promise<MintResult> {
  const { plotId, receiverAddress, metadataBaseUrl } = params;
  const algod   = getAlgodClient();
  const account = getAdminAccount();
  const network = getNetwork();

  // Strip trailing slash from metadata base URL to avoid double-slash in assetURL.
  const baseUrl = metadataBaseUrl.replace(/\/+$/, "");

  // ── Settle any earlier operation for this plot ──────────────────────────────────────
  // A live operation means this plot already has, or may have, an ASA. It is settled from
  // the chain by transaction id, never by indexer freshness: confirmed -> reuse, unknown ->
  // hold, definitely not created -> proceed.
  const store = mintStore;
  const live = await store.findLive(plotId);
  if (live) {
    let decision;
    try {
      decision = await resolveLiveOperation(live, settleDeps(store));
    } catch (error) {
      if (error instanceof ChainUnverifiedError) throw error;
      const reason = error instanceof Error ? error.message : String(error);
      throw new ChainUnverifiedError(`could not settle the earlier mint for plotId=${plotId}: ${reason}`);
    }
    if (decision.kind === "exists") {
      const holder = await verifyAssetHolder(decision.assetId);
      if (holder === undefined) {
        throw new ChainUnverifiedError(`plotId=${plotId} has ASA ${decision.assetId} but its holder cannot be verified`);
      }
      console.log(`[chain/land] plotId=${plotId} has a confirmed ASA assetId=${decision.assetId}; nothing created`);
      return {
        assetId: decision.assetId,
        createTxId: live.createTxId ?? "",
        transferTxId: undefined,
        custodyHeld: holder === account.addr.toString(),
        mintedToAddress: holder,
      };
    }
    if (decision.kind === "wait") throw new ChainUnverifiedError(decision.reason);
  }

  // ── Duplicate-ASA guard ────────────────────────────────────────────────────
  // A retry after a crash or a failed DB write must not create a second ASA for
  // the same plot. Reuse the ASA the chain already holds; refuse if unverified.
  const existing = await checkPlotMintExists(plotId, () =>
    withChainDeadline("plot ASA lookup", () => listAdminPlotAssets(plotId)),
  );
  if (existing.kind === "unverified") {
    throw new ChainUnverifiedError(
      `mintLandNft refused to create an ASA for plotId=${plotId}: ${existing.reason}`
    );
  }
  if (existing.kind === "exists") {
    const holder = await verifyAssetHolder(existing.assetId);
    if (holder === undefined) {
      throw new ChainUnverifiedError(`plotId=${plotId} has ASA ${existing.assetId} but its holder cannot be verified`);
    }
    console.log(`[chain/land] plotId=${plotId} already has ASA assetId=${existing.assetId}; reusing it, nothing created`);
    return {
      assetId: existing.assetId,
      createTxId: "",
      transferTxId: undefined,
      custodyHeld: holder === account.addr.toString(),
      mintedToAddress: holder,
    };
  }

  // ── Create the NFT ASA ─────────────────────────────────────────────────────
  // Take the plot's single live operation slot before anything is built or sent. The database
  // allows one live operation per plot across every process.
  const begun = await store.begin(plotId, Date.now());
  if (begun.kind === "busy") {
    throw new ChainUnverifiedError(`another mint for plotId=${plotId} is in progress`);
  }
  const op = begun.op;

  let createSp: Awaited<ReturnType<ReturnType<typeof algod.getTransactionParams>["do"]>>;
  try {
    createSp = await withChainDeadline("plot ASA transaction parameters", () => algod.getTransactionParams().do());
  } catch (error) {
    // Nothing was built or sent: the slot is released.
    await store.abandon(op.id, `failed before submission: ${error instanceof Error ? error.message : String(error)}`, Date.now());
    throw error;
  }

  const createTxn = algosdk.makeAssetCreateTxnWithSuggestedParamsFromObject({
    sender:         account.addr.toString(),
    total:          BigInt(1),
    decimals:       0,
    defaultFrozen:  false,
    unitName:       "PLOT",
    assetName:      `Frontier Plot #${plotId}`,
    assetURL:       `${baseUrl}/nft/metadata/${plotId}#arc3`,
    // On TestNet: all roles set to admin for recovery.
    // Production mainnet: freeze and clawback should be empty strings ("").
    manager:        account.addr.toString(),
    reserve:        account.addr.toString(),
    freeze:         network === "mainnet" ? undefined : account.addr.toString(),
    clawback:       network === "mainnet" ? undefined : account.addr.toString(),
    suggestedParams: createSp,
    note:           new TextEncoder().encode(`FRONTIER Plot NFT #${plotId} - ${network}`),
  });

  // From here on the chain may hold the ASA even if this function throws. A failed
  // submission or confirmation is an unknown outcome, never a clean failure.
  const signedCreate = createTxn.signTxn(account.sk);
  const expectedTxId = createTxn.txID();
  // Record the transaction identity and validity window BEFORE sending, so any process can
  // settle an unknown outcome by transaction id. If this write fails, nothing has been sent.
  try {
    await store.recordSubmitted(
      op.id,
      { txId: expectedTxId, firstValid: Number(createSp.firstValid), lastValid: Number(createSp.lastValid) },
      Date.now(),
    );
  } catch (error) {
    await store.abandon(op.id, "could not record the submission", Date.now()).catch(() => undefined);
    throw error;
  }
  let createTxId: string;
  let confirmedCreate: unknown;
  try {
    const createResponse = await withChainDeadline("plot ASA create submit", () => algod.sendRawTransaction(signedCreate).do());
    createTxId = createResponse.txid || expectedTxId;
    confirmedCreate = await withChainDeadline(
      "plot ASA create confirmation",
      () => algosdk.waitForConfirmation(algod, createTxId, 2),
      CHAIN_CONFIRM_TIMEOUT_MS,
    );
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new ChainUnverifiedError(`plot ASA create ${expectedTxId} outcome unknown: ${reason}`);
  }
  const assetId: AssetId = Number(
    (confirmedCreate as any).assetIndex ?? (confirmedCreate as any)["asset-index"]
  );

  if (!assetId) {
    // Confirmed but no asset id: an unknown outcome, never a refund (third review, finding 9).
    throw new ChainUnverifiedError(`mintLandNft: no assetIndex in confirmed create tx ${createTxId} for plotId=${plotId}`);
  }

  // Record the confirmation. If this write fails the ASA still exists; the operation stays
  // 'submitted' and is settled by transaction id on the next call, so it is not an error here.
  await store.recordConfirmed(op.id, { assetId, holder: account.addr.toString() }, Date.now()).catch((error) => {
    console.error(`[chain/land] plotId=${plotId} confirmed ASA ${assetId} but the operation record was not updated:`, error);
  });

  console.log(
    `[chain/land] plotId=${plotId} ASA created assetId=${assetId} txId=${createTxId}` +
    ` | custody: admin holds until buyer opts in (receiverAddress=${receiverAddress})`
  );

  // NFT stays in admin custody. Buyer calls POST /api/nft/deliver/:plotId after
  // opting into ASA ${assetId} in their wallet.
  return {
    assetId,
    createTxId,
    transferTxId:   undefined,
    custodyHeld:    true,
    mintedToAddress: account.addr.toString(),
  };
}

// ── Transfer ──────────────────────────────────────────────────────────────────

/**
 * Transfer an already-minted Plot NFT from admin to a receiver.
 * Used when:
 *   - Buyer opts in after initial custody-held mint
 *   - Admin-initiated secondary delivery
 *
 * Caller must verify the receiver has opted into the ASA before calling this.
 */
export async function transferLandNft(params: TransferLandParams): Promise<{ txId: string }> {
  const { assetId, toAddress, note } = params;
  const algod   = getAlgodClient();
  const account = getAdminAccount();
  const sp      = await algod.getTransactionParams().do();

  const txn = algosdk.makeAssetTransferTxnWithSuggestedParamsFromObject({
    sender:          account.addr.toString(),
    receiver:        toAddress,
    amount:          1,
    assetIndex:      assetId,
    suggestedParams: sp,
    note:            new TextEncoder().encode(note ?? `FRONTIER Land NFT transfer to ${toAddress}`),
  });

  const signed   = txn.signTxn(account.sk);
  const response = await algod.sendRawTransaction(signed).do();
  const txId     = response.txid || txn.txID();

  await algosdk.waitForConfirmation(algod, txId, 2);

  console.log(`[chain/land] Transferred assetId=${assetId} to ${toAddress} txId=${txId}`);
  return { txId };
}

/**
 * Attempt delivery of a custody-held NFT. Returns success/failure without throwing.
 * Called on a background retry loop — safe to call multiple times.
 */
export async function attemptDelivery(
  assetId: AssetId,
  toAddress: string,
  plotId: number
): Promise<{ delivered: boolean; reason?: string }> {
  return attemptNftDelivery(assetId, toAddress, {
    transfer: () => transferLandNft({ assetId, toAddress, note: `FRONTIER Plot #${plotId} delivery` }),
    label: `[chain/land] attemptDelivery failed plotId=${plotId}`,
  });
}
