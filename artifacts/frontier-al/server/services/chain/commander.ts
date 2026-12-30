/**
 * server/services/chain/commander.ts
 *
 * FRONTIER Commander NFT (ASA) mint and transfer service.
 *
 * Mirrors land.ts pattern exactly. Custodian model: NFT is held by admin
 * after minting; buyer calls POST /api/nft/deliver-commander/:commanderId
 * after opting in to receive it.
 *
 * On mainnet: freeze/clawback are unset → freely tradeable on secondary markets.
 *
 * No UI imports. No route logic. No game state.
 */

import { paymentNoteNamesPlot, paymentNoteNamesOfficer } from "../../purchase/redemption";
import algosdk from "algosdk";
import { getAlgodClient, getAdminAccount, getNetwork, getIndexerClient } from "./client";
import { attemptNftDelivery } from "./delivery";
import type { CreatedAssetLike } from "./commanderAsaLookup";
import type { AssetId, MintResult } from "./types";

// ── Types ─────────────────────────────────────────────────────────────────────

export interface MintCommanderParams {
  commanderId:     string; // UUID from CommanderAvatar.id
  tier:            "sentinel" | "phantom" | "reaper";
  receiverAddress: string; // buyer's Algorand wallet (held in custody until opt-in)
  metadataBaseUrl: string; // PUBLIC_BASE_URL — baked permanently into on-chain ASA
}

export interface TransferCommanderParams {
  assetId:   AssetId;
  toAddress: string;
  note?:     string;
}

// ── Mint ──────────────────────────────────────────────────────────────────────

/**
 * Mint a FRONTIER Commander NFT (1-of-1 Algorand ASA).
 *
 * NFT is held in admin custody after creation — buyer opts in then calls deliver.
 * Idempotency: caller must check the DB before calling this function.
 */
export async function mintCommanderNft(params: MintCommanderParams): Promise<MintResult> {
  const { commanderId, tier, receiverAddress, metadataBaseUrl } = params;
  const algod   = getAlgodClient();
  const account = getAdminAccount();
  const network = getNetwork();

  const baseUrl = metadataBaseUrl.replace(/\/+$/, "");
  const shortId = commanderId.slice(0, 8);

  // Algorand ASA name limit is 32 bytes. Keep well under the limit.
  // "FRONTIER SENTINEL #aa4a26e8" = 27 chars (longest tier "sentinel" = 8 chars)
  const tierUpper = tier.toUpperCase(); // SENTINEL / PHANTOM / REAPER (7–8 chars)
  const assetName = `FRONTIER ${tierUpper} #${shortId}`; // max 27 chars

  const createSp = await algod.getTransactionParams().do();

  const createTxn = algosdk.makeAssetCreateTxnWithSuggestedParamsFromObject({
    sender:         account.addr.toString(),
    total:          BigInt(1),
    decimals:       0,
    defaultFrozen:  false,
    unitName:       "CMDR",
    assetName,
    assetURL:       `${baseUrl}/nft/metadata/commander/${commanderId}#arc3`,
    manager:        account.addr.toString(),
    reserve:        account.addr.toString(),
    // Mainnet: no freeze/clawback → freely tradeable on secondary markets.
    // Testnet: keep all roles for recovery during development.
    freeze:         network === "mainnet" ? undefined : account.addr.toString(),
    clawback:       network === "mainnet" ? undefined : account.addr.toString(),
    suggestedParams: createSp,
    note:           new TextEncoder().encode(`FRONTIER Commander NFT ${tier} #${shortId} - ${network}`),
  });

  const signedCreate   = createTxn.signTxn(account.sk);
  const createResponse = await algod.sendRawTransaction(signedCreate).do();
  const createTxId     = createResponse.txid || createTxn.txID();

  const confirmedCreate = await algosdk.waitForConfirmation(algod, createTxId, 2);
  const assetId: AssetId = Number(
    (confirmedCreate as any).assetIndex ?? (confirmedCreate as any)["asset-index"]
  );

  if (!assetId) {
    throw new Error(
      `[chain/commander] mintCommanderNft: no assetIndex in confirmed create tx ${createTxId} for commanderId=${commanderId}`
    );
  }

  console.log(
    `[chain/commander] commanderId=${commanderId} tier=${tier} ASA created assetId=${assetId} txId=${createTxId}` +
    ` | custody: admin holds until buyer opts in (receiverAddress=${receiverAddress})`
  );

  return {
    assetId,
    createTxId,
    transferTxId:    undefined,
    custodyHeld:     true,
    mintedToAddress: account.addr.toString(),
  };
}

// ── Transfer ──────────────────────────────────────────────────────────────────

/**
 * Transfer an already-minted Commander NFT from admin to a receiver.
 * Caller must verify the receiver has opted into the ASA before calling this.
 */
export async function transferCommanderNft(params: TransferCommanderParams): Promise<{ txId: string }> {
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
    note:            new TextEncoder().encode(note ?? `FRONTIER Commander NFT transfer to ${toAddress}`),
  });

  const signed   = txn.signTxn(account.sk);
  const response = await algod.sendRawTransaction(signed).do();
  const txId     = response.txid || txn.txID();

  await algosdk.waitForConfirmation(algod, txId, 2);

  console.log(`[chain/commander] Transferred assetId=${assetId} to ${toAddress} txId=${txId}`);
  return { txId };
}

// ── Liquidity Split ───────────────────────────────────────────────────────────

/**
 * Forward `microAlgo` to the LIQUIDITY_WALLET (env var).
 * Fire-and-forget — caller should not await or block on this.
 */
export async function forwardLiquiditySplit(microAlgo: number, note: string): Promise<void> {
  const liquidityWallet = process.env.LIQUIDITY_WALLET;
  if (!liquidityWallet || !algosdk.isValidAddress(liquidityWallet)) {
    console.warn("[chain/commander] LIQUIDITY_WALLET not set or invalid — skipping liquidity split");
    return;
  }

  const algod   = getAlgodClient();
  const account = getAdminAccount();
  const sp      = await algod.getTransactionParams().do();

  const txn = algosdk.makePaymentTxnWithSuggestedParamsFromObject({
    sender:          account.addr.toString(),
    receiver:        liquidityWallet,
    amount:          BigInt(microAlgo),
    suggestedParams: sp,
    note:            new TextEncoder().encode(note),
  });

  const signed   = txn.signTxn(account.sk);
  const response = await algod.sendRawTransaction(signed).do();
  const txId     = response.txid || txn.txID();

  await algosdk.waitForConfirmation(algod, txId, 2);
  console.log(`[chain/commander] Liquidity split ${microAlgo} microAlgo → ${liquidityWallet} txId=${txId}`);
}

// ── Delivery ──────────────────────────────────────────────────────────────────

/**
 * Attempt delivery of a custody-held Commander NFT.
 * Checks opt-in status first; safe to call multiple times.
 */
export async function attemptCommanderDelivery(
  assetId: AssetId,
  toAddress: string,
  commanderId: string
): Promise<{ delivered: boolean; reason?: string }> {
  return attemptNftDelivery(assetId, toAddress, {
    transfer: () => transferCommanderNft({ assetId, toAddress, note: `FRONTIER Commander NFT ${commanderId} delivery` }),
    label: `[chain/commander] attemptCommanderDelivery failed commanderId=${commanderId}`,
  });
}

// ── Payment Verification ──────────────────────────────────────────────────────

/**
 * Verify an ALGO payment transaction via the Algorand Indexer.
 * Returns the amount (in microAlgo) if valid, throws otherwise.
 *
 * Checks:
 *  - txn is confirmed on-chain
 *  - sender matches expectedSender
 *  - receiver matches admin wallet
 *  - amount >= minMicroAlgo
 *  - carries no close-remainder or rekey rider (a clean payment never does;
 *    their presence means the txn is doing more than a simple payment)
 */
export async function verifyAlgoPayment(params: {
  txId:            string;
  expectedSender:  string;
  minMicroAlgo:    number;
  /** For land: the payment's note must name this plot. */
  plotId?:         number;
  /** For an officer: the payment's note must name this tier. */
  officerTier?:    string;
  /** Defaults to the admin wallet; a refund is checked in the other direction. */
  expectedReceiver?: string;
}): Promise<{ amountMicroAlgo: number }> {
  const { txId, expectedSender, minMicroAlgo, plotId, officerTier } = params;
  const indexer   = getIndexerClient();
  const adminAddr = (await import("./client")).getAdminAddress();

  let txnInfo: any;
  try {
    txnInfo = await indexer.lookupTransactionByID(txId).do();
  } catch (err) {
    throw new Error(`[chain/commander] Payment txn not found on indexer: ${txId}`);
  }

  const txn = txnInfo.transaction ?? txnInfo;
  if (!txn) throw new Error(`[chain/commander] Empty txn response for txId=${txId}`);

  // Confirmed check: confirmed-round must be set and > 0
  const confirmedRound = txn["confirmed-round"] ?? txn.confirmedRound ?? 0;
  if (!confirmedRound || confirmedRound === 0) {
    throw new Error(`[chain/commander] Payment txn ${txId} is not yet confirmed on-chain`);
  }

  // Type must be pay. Dual-shape like the other fields: raw indexer JSON is
  // kebab-case ("tx-type"); algosdk v3 client models are camelCase (txType) —
  // without the fallback every real v3 verification throws here.
  const txType = txn["tx-type"] ?? txn.txType;
  if (txType !== "pay") {
    throw new Error(`[chain/commander] txn ${txId} is not a payment txn (type=${txType})`);
  }

  const payFields = txn["payment-transaction"] ?? txn.paymentTransaction ?? {};
  const receiver  = payFields.receiver ?? payFields["receiver"];
  const amount    = Number(payFields.amount ?? 0);
  const sender    = txn.sender;

  // Reject any close-remainder or rekey rider. A legitimate purchase payment is
  // a plain transfer to the admin; a close/rekey rider means the txn also drains
  // or seizes control of an account. We must never honor such a txn as a simple
  // payment. Dual-shape (kebab-case indexer JSON / camelCase v3 models). This is
  // a tightening guard — it can only reject, never widen what gets accepted.
  const closeRemainderTo = payFields["close-remainder-to"] ?? payFields.closeRemainderTo;
  const closeAmount      = Number(payFields["close-amount"] ?? payFields.closeAmount ?? 0);
  if (closeRemainderTo || closeAmount > 0) {
    throw new Error(`[chain/commander] Payment txn ${txId} carries a close-remainder rider — rejected`);
  }
  const rekeyTo = txn["rekey-to"] ?? txn.rekeyTo;
  if (rekeyTo) {
    throw new Error(`[chain/commander] Payment txn ${txId} carries a rekey rider — rejected`);
  }

  if (plotId !== undefined && !paymentNoteNamesPlot(txn.note, plotId)) {
    throw new Error(`[chain/commander] Payment txn ${txId} was not made for plot ${plotId}`);
  }
  if (officerTier !== undefined && !paymentNoteNamesOfficer(txn.note, officerTier)) {
    throw new Error(`[chain/commander] Payment txn ${txId} was not made for a ${officerTier} officer`);
  }
  if (sender !== expectedSender) {
    throw new Error(`[chain/commander] Payment sender mismatch: got ${sender}, expected ${expectedSender}`);
  }
  if (receiver !== (params.expectedReceiver ?? adminAddr)) {
    throw new Error(`[chain/commander] Payment receiver mismatch: got ${receiver}, expected ${params.expectedReceiver ?? adminAddr}`);
  }
  if (amount < minMicroAlgo) {
    throw new Error(
      `[chain/commander] Insufficient payment: got ${amount} microAlgo, required ${minMicroAlgo}`
    );
  }

  // The Indexer supplies the transaction fields, but it is not the finality
  // authority. Require algod to report this exact txid as confirmed at the
  // same round, and fail closed if the node cannot verify it.
  let algodConfirmedRound: number;
  try {
    const algodTxn = await getAlgodClient().pendingTransactionInformation(txId).do() as unknown as {
      "confirmed-round"?: number | bigint;
      confirmedRound?: number | bigint;
    };
    algodConfirmedRound = Number(algodTxn["confirmed-round"] ?? algodTxn.confirmedRound ?? 0);
  } catch {
    throw new Error(`[chain/commander] Algod could not confirm payment ${txId}`);
  }
  if (!Number.isSafeInteger(algodConfirmedRound) || algodConfirmedRound <= 0 || algodConfirmedRound !== Number(confirmedRound)) {
    throw new Error(`[chain/commander] Algod confirmation did not match Indexer round for payment ${txId}`);
  }

  return { amountMicroAlgo: amount };
}

// ── Idempotent Mint Orchestration ───────────────────────────────────────────

/**
 * Single-flight lock keyed by commanderId. Two concurrent retry/mint calls for
 * the same commander must never both reach the chain and create two ASAs. The
 * first caller's promise is shared; later callers await the same result.
 *
 * No UI imports. No route logic. No game state. Pure (module-scoped Map).
 */
const _commanderMintLocks = new Map<string, Promise<unknown>>();

export function withCommanderMintLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const existing = _commanderMintLocks.get(key) as Promise<T> | undefined;
  if (existing) return existing;

  const promise = fn().finally(() => {
    if (_commanderMintLocks.get(key) === promise) _commanderMintLocks.delete(key);
  });
  _commanderMintLocks.set(key, promise);
  return promise;
}

/** True while a mint for this commander holds the lock in THIS process. */
export function isCommanderMintInFlight(key: string): boolean {
  return _commanderMintLocks.has(key);
}

/**
 * A 'pending' idempotency row older than this, with no mint running in this
 * process, is treated as abandoned. A mint takes seconds; the margin covers a
 * slow chain. The pending row is written before the mint starts and only the
 * running process updates it, so a restart (or a failed DB write in the
 * failure handler) used to leave it pending forever.
 */
export const COMMANDER_MINT_STALE_MS = 10 * 60 * 1000;

function isAbandonedPendingMint(
  updatedAt: number | string | bigint | null | undefined,
  now: number | undefined,
  inFlight: boolean | undefined,
): boolean {
  if (inFlight) return false;
  // Unknown age: assume it may still be running (the old, safe behaviour).
  if (updatedAt == null || now == null) return false;
  return now - Number(updatedAt) > COMMANDER_MINT_STALE_MS;
}

export type CommanderRetryDecision =
  | { kind: "already_minted"; assetId: number }
  | { kind: "already_minting" }
  | { kind: "mint"; afterStalePending?: boolean };

/**
 * Pure decision for the retry endpoint. Prevents duplicate ASAs (category E)
 * and parallel in-flight retries.
 *
 * - An existing `commander_nfts` row with an assetId ⇒ the ASA already exists.
 * - An idempotency row already 'confirmed' with an assetId ⇒ chain mint
 *   succeeded but may have been orphaned before the DB row was written
 *   (category C) — treat as already minted, do NOT mint again.
 * - An idempotency row 'pending' ⇒ a mint is in flight; block the retry, unless
 *   the row is stale and nothing in this process is minting (see
 *   COMMANDER_MINT_STALE_MS). Then a retry may mint, flagged `afterStalePending`.
 *   Residual risk: if the old process died after the chain confirmed the ASA but
 *   before the DB row was written, that retry mints a second ASA.
 * - Otherwise ⇒ safe to mint.
 */
export function decideCommanderRetry(input: {
  existingNftAssetId: number | null | undefined;
  idempotencyStatus: string | null | undefined;
  idempotencyAssetId: number | null | undefined;
  /** When the pending row was last written (ms). Omit if unknown. */
  idempotencyUpdatedAt?: number | string | bigint | null;
  /** Current time (ms). Omit if unknown. */
  now?: number;
  /** Whether a mint for this commander holds the lock in this process. */
  inFlight?: boolean;
}): CommanderRetryDecision {
  if (input.existingNftAssetId) {
    return { kind: "already_minted", assetId: Number(input.existingNftAssetId) };
  }
  if (input.idempotencyStatus === "confirmed" && input.idempotencyAssetId) {
    return { kind: "already_minted", assetId: Number(input.idempotencyAssetId) };
  }
  if (input.idempotencyStatus === "pending") {
    if (isAbandonedPendingMint(input.idempotencyUpdatedAt, input.now, input.inFlight)) {
      return { kind: "mint", afterStalePending: true };
    }
    return { kind: "already_minting" };
  }
  return { kind: "mint" };
}

/**
 * What the commander NFT status route shows while no NFT row exists yet. An
 * abandoned pending row shows as "failed" so the card offers Retry Mint,
 * instead of "Minting…" forever. Returns null when the row says nothing useful.
 */
export function commanderMintStatusFromIdempotency(
  row: { status: string; updatedAt: number | string | bigint } | null | undefined,
  now: number,
  inFlight: boolean,
): "minting" | "failed" | null {
  if (!row) return null;
  if (row.status === "failed") return "failed";
  if (row.status === "pending") {
    return isAbandonedPendingMint(row.updatedAt, now, inFlight) ? "failed" : "minting";
  }
  return null;
}

/**
 * The commander ASAs the admin account has created, for the duplicate-ASA check
 * (see commanderAsaLookup.ts). LocalNet has no indexer, so ask the node there.
 * Elsewhere the admin account creates far too many assets (every plot) for one
 * node call, so page the indexer, narrowed to the commander unit name "CMDR".
 * Throws if the chain cannot be reached: the caller then refuses to mint.
 */
export async function listAdminCreatedCommanderAssets(): Promise<CreatedAssetLike[]> {
  const admin = getAdminAccount().addr.toString();
  if (getNetwork() === "localnet") {
    const info: any = await getAlgodClient().accountInformation(admin).do();
    return info["created-assets"] ?? info.createdAssets ?? [];
  }
  const found: CreatedAssetLike[] = [];
  let next: string | undefined;
  do {
    let query = getIndexerClient().searchForAssets().creator(admin).unit("CMDR").limit(1000);
    if (next) query = query.nextToken(next);
    const page: any = await query.do();
    found.push(...(page.assets ?? []));
    next = page["next-token"] ?? page.nextToken ?? undefined;
  } while (next);
  return found;
}
