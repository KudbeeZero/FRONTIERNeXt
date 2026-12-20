/**
 * server/services/chain/asa.ts
 *
 * FRONTIER ASA (Algorand Standard Asset) management.
 *
 * GUARDRAIL: MainNet never creates an ASCEND ASA. TestNet refuses implicit
 * creation when no pinned or matching ASA exists. A fresh LocalNet may create
 * its disposable ASA; creating a second ASA on a non-MainNet network requires
 * FORCE_NEW_ASA=true.
 */

import algosdk from "algosdk";
import { getAlgodClient, getAdminAccount, getNetwork } from "./client";
import type { AssetId, CreateAsaParams } from "./types";

const ASCEND_ASA_TOTAL_SUPPLY = 1_000_000_000n;
const ASCEND_ASA_DECIMALS     = 6;

// Module-scoped singleton — set once on startup, never changes during process lifetime.
let _ascendAsaId: AssetId | null = null;

export function getAscendAsaId(): AssetId | null {
  return _ascendAsaId;
}

export function setAscendAsaId(id: AssetId): void {
  _ascendAsaId = id;
  console.log(`[chain/asa] FRONTIER ASA ID set to: ${id}`);
}

/**
 * Read ASCEND_ASA_ID from environment and validate it.
 * Returns the parsed ID if set and valid, null if unset.
 * Throws if set but invalid (non-numeric or non-positive).
 */
export function getPinnedAscendAsaId(): AssetId | null {
  const envVal = process.env.ASCEND_ASA_ID;
  if (!envVal) return null;
  
  const parsed = Number(envVal);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new Error(
      `[chain/asa] ASCEND_ASA_ID env var is set but invalid: "${envVal}". ` +
      `Must be a positive integer (the Algorand ASA asset ID).`
    );
  }
  
  return parsed;
}

// ── Lookup ────────────────────────────────────────────────────────────────────

/**
 * Search the admin account's created assets for an ASA matching name/unitName.
 * Returns the assetId, or null if not found.
 */
export async function lookupAsaByCreator(
  creatorAddress: string,
  { name, unitName }: { name?: string; unitName?: string }
): Promise<AssetId | null> {
  try {
    const algod       = getAlgodClient();
    const accountInfo = await algod.accountInformation(creatorAddress).do();
    const created: any[] = (accountInfo as any)["created-assets"] ?? (accountInfo as any).createdAssets ?? [];

    for (const asset of created) {
      const params     = asset.params ?? asset;
      const assetName  = params.name ?? params["asset-name"] ?? "";
      const assetUnit  = params["unit-name"] ?? params.unitName ?? "";
      const matchName  = !name     || assetName === name;
      const matchUnit  = !unitName || assetUnit === unitName;

      if (matchName && matchUnit) {
        const assetId = asset.index ?? asset["asset-id"] ?? asset.assetIndex;
        if (assetId) {
          console.log(`[chain/asa] Found existing ASA: name="${assetName}" id=${assetId}`);
          return Number(assetId);
        }
      }
    }
    return null;
  } catch (err) {
    console.error("[chain/asa] lookupAsaByCreator failed:", err);
    return null;
  }
}

// ── Create ────────────────────────────────────────────────────────────────────

/**
 * Create a new Algorand Standard Asset.
 * Caller is responsible for ensuring this is intentional (check FORCE_NEW_ASA
 * or use getOrCreateAscendAsa for the FRONTIER token).
 */
export async function createAsa(params: CreateAsaParams): Promise<{ assetId: AssetId; txId: string }> {
  const algod   = getAlgodClient();
  const account = getAdminAccount();
  const sp      = await algod.getTransactionParams().do();
  const network = getNetwork();

  const txn = algosdk.makeAssetCreateTxnWithSuggestedParamsFromObject({
    sender:         account.addr.toString(),
    total:          params.total,
    decimals:       params.decimals,
    defaultFrozen:  false,
    unitName:       params.unitName,
    assetName:      params.name,
    assetURL:       params.url,
    manager:        params.manager ?? account.addr.toString(),
    reserve:        params.reserve ?? account.addr.toString(),
    freeze:         params.freeze,
    clawback:       params.clawback,
    suggestedParams: sp,
    note:           new TextEncoder().encode(params.note ?? `${params.name} - ${network}`),
  });

  const signed   = txn.signTxn(account.sk);
  const response = await algod.sendRawTransaction(signed).do();
  const txId     = response.txid || txn.txID();

  const confirmed = await algosdk.waitForConfirmation(algod, txId, 4);
  const assetId   = Number((confirmed as any).assetIndex ?? (confirmed as any)["asset-index"]);

  if (!assetId) throw new Error(`[chain/asa] createAsa: no assetIndex in confirmed tx ${txId}`);

  console.log(`[chain/asa] Created ASA "${params.name}" assetId=${assetId} txId=${txId}`);
  return { assetId, txId };
}

// ── Get or Create FRONTIER Token ──────────────────────────────────────────────

/**
 * Idempotent bootstrap: returns the pinned or matching FRONTIER ASA. LocalNet
 * may create its first disposable ASA. TestNet requires an explicit force flag
 * for a missing token, and MainNet never creates an ASCEND ASA.
 *
 * Decision log is emitted to console so it surfaces in monitoring.
 */
export async function getOrCreateAscendAsa(
  { forceNew = false }: { forceNew?: boolean } = {}
): Promise<AssetId> {
  // 1. Already resolved in this process run
  if (_ascendAsaId) {
    return _ascendAsaId;
  }

  // 2. Pin from environment — authoritative if set
  const pinned = getPinnedAscendAsaId();
  if (pinned) {
    console.log(`[chain/asa] ASCEND_ASA_ID env var set — pinning ASA to ${pinned}`);
    _ascendAsaId = pinned;
    return pinned;
  }

  const network = getNetwork();
  if (network === "mainnet" && forceNew) {
    throw new Error("FORCE_NEW_ASA cannot create an ASCEND token on MainNet");
  }

  const adminAddr = getAdminAccount().addr.toString();

  // 3. Look up on-chain by name
  const existing = await lookupAsaByCreator(adminAddr, { name: "Ascend", unitName: "ASCEND" });

  if (existing) {
    if (forceNew) {
      console.warn(
        `[chain/asa] FORCE_NEW_ASA=true but existing Ascend ASA ${existing} found. ` +
        "Creating a SECOND token. This is intentional."
      );
    } else {
      console.log(`[chain/asa] Using existing Ascend ASA: ${existing}`);
      _ascendAsaId = existing;
      return existing;
    }
  }

  if (!existing && !forceNew && network !== "localnet") {
    throw new Error("No existing ASCEND ASA found; refusing implicit creation");
  }
  if (!existing && !forceNew) {
    console.log("[chain/asa] No existing Ascend ASA found. Creating disposable LocalNet token.");
  }

  // 4. Create — clawback MUST be set so fireBurn / clawbackAscendAsa work on-chain.
  const { assetId } = await createAsa({
    name:     "Ascend",
    unitName: "ASCEND",
    total:    ASCEND_ASA_TOTAL_SUPPLY * BigInt(Math.pow(10, ASCEND_ASA_DECIMALS)),
    decimals: ASCEND_ASA_DECIMALS,
    url:      process.env.PUBLIC_BASE_URL ?? "https://frontier-al.app",
    note:     `Ascend Game Token - ${getNetwork()}`,
    // SEV1 fix: clawback role = admin so clawbackAscendAsa / fireBurn succeed on-chain.
    clawback: adminAddr,
  });

  _ascendAsaId = assetId;
  return assetId;
}

// ── Opt-in Check ──────────────────────────────────────────────────────────────

export async function isAddressOptedIn(address: string, assetId?: AssetId): Promise<boolean> {
  const targetId = assetId ?? _ascendAsaId;
  if (!targetId) return false;

  try {
    const algod       = getAlgodClient();
    const accountInfo = await algod.accountInformation(address).do();
    const assets: any[] = (accountInfo as any).assets ?? [];
    return assets.some((a: any) => {
      const id = a.assetId ?? a["asset-id"] ?? a.assetIndex;
      return Number(id) === targetId;
    });
  } catch (err) {
    console.error(`[chain/asa] isAddressOptedIn failed for ${address}:`, err);
    return false;
  }
}

// ── Batched FRONTIER ASA Transfer ─────────────────────────────────────────────
// Groups pending transfers into Algorand atomic transaction groups (max 16)
// to reduce fees and confirm all transfers in a single round.

interface PendingTransfer {
  toAddress: string;
  amount: number;
  resolve: (txId: string) => void;
  reject: (err: Error) => void;
}

class AscendTransferBatcher {
  private _pending: PendingTransfer[] = [];
  private _flushTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly MAX_BATCH  = 16;
  private readonly FLUSH_MS   = 5_000;

  queue(toAddress: string, amount: number): Promise<string> {
    return new Promise((resolve, reject) => {
      this._pending.push({ toAddress, amount, resolve, reject });
      this._maybeFlush();
    });
  }

  private _maybeFlush() {
    if (this._pending.length >= this.MAX_BATCH) {
      if (this._flushTimer) { clearTimeout(this._flushTimer); this._flushTimer = null; }
      this._doFlush();
    } else if (!this._flushTimer) {
      this._flushTimer = setTimeout(() => { this._flushTimer = null; this._doFlush(); }, this.FLUSH_MS);
    }
  }

  private async _doFlush() {
    if (this._pending.length === 0) return;
    const batch = this._pending.splice(0, this.MAX_BATCH);
    try {
      const txIds = await _sendAtomicTransfers(batch.map(b => ({ toAddress: b.toAddress, amount: b.amount })));
      batch.forEach((item, i) => item.resolve(txIds[i] ?? txIds[0]));
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      batch.forEach(item => item.reject(error));
    }
    if (this._pending.length > 0) this._maybeFlush();
  }
}

async function _sendAtomicTransfers(
  transfers: Array<{ toAddress: string; amount: number }>
): Promise<string[]> {
  const targetId = _ascendAsaId;
  if (!targetId) throw new Error("[chain/asa] batchedTransferAscendAsa: no ASA ID available");

  const algod   = getAlgodClient();
  const account = getAdminAccount();
  const network = getNetwork();
  const sp      = await algod.getTransactionParams().do();
  const batchTs = Date.now();

  const txns = transfers.map(({ toAddress, amount }, index) => {
    const amountUnits = Math.floor(amount * Math.pow(10, ASCEND_ASA_DECIMALS));
    const note = JSON.stringify({
      game: "FRONTIER", v: 1, type: "batch_claim",
      amt: amount, to: toAddress, batchIdx: index,
      batchSize: transfers.length, ts: batchTs, network,
    });
    return algosdk.makeAssetTransferTxnWithSuggestedParamsFromObject({
      sender: account.addr.toString(), receiver: toAddress,
      amount: amountUnits, assetIndex: targetId, suggestedParams: sp,
      note: new TextEncoder().encode(`ASCEND:${note}`),
    });
  });

  if (txns.length > 1) algosdk.assignGroupID(txns);

  const signedTxns = txns.map(txn => txn.signTxn(account.sk));
  const response   = await algod.sendRawTransaction(signedTxns).do();
  const firstTxId  = response.txid || txns[0].txID();
  await algosdk.waitForConfirmation(algod, firstTxId, 2);

  console.log(`[chain/asa] Atomic batch: ${txns.length} transfer(s) confirmed, firstTxId=${firstTxId}`);
  return txns.map(txn => txn.txID());
}

/** Singleton — import and call .queue() from route handlers */
const _batcher = new AscendTransferBatcher();

/**
 * Queue a FRONTIER ASA transfer. Batches up to 16 transfers per Algorand
 * atomic group; flushes after 5s of inactivity or when the group is full.
 * Resolves with the on-chain txId once the batch confirms.
 */
export function batchedTransferAscendAsa(toAddress: string, amount: number): Promise<string> {
  return _batcher.queue(toAddress, amount);
}

/**
 * Clawback ASCEND tokens from a player wallet back to the admin wallet.
 * Used when a player spends tokens on in-game actions (build, attack, commander mint, etc).
 * The admin wallet must be the clawback address on the FRONTIER ASA.
 * Fire-and-forget safe — logs failure without throwing so game action is not blocked.
 */
export async function clawbackAscendAsa(
  fromAddress: string,
  amount: number,
  note?: string
): Promise<string | null> {
  const asaId = _ascendAsaId;
  if (!asaId) {
    console.warn('[chain/asa] clawbackAscendAsa: ASA ID not set, skipping clawback');
    return null;
  }
  if (amount <= 0) return null;

  try {
    const algod   = getAlgodClient();
    const account = getAdminAccount();
    const sp      = await algod.getTransactionParams().do();
    const microAmount = BigInt(Math.round(amount * 1_000_000));

    const txn = algosdk.makeAssetTransferTxnWithSuggestedParamsFromObject({
      sender:          account.addr.toString(),
      receiver:        account.addr.toString(),
      assetSender:     fromAddress,
      amount:          microAmount,
      assetIndex:      asaId,
      suggestedParams: sp,
      note:            new TextEncoder().encode(note ?? `FRONTIER burn: ${amount} from ${fromAddress}`),
    });

    const signed   = txn.signTxn(account.sk);
    const response = await algod.sendRawTransaction(signed).do();
    const txId     = response.txid || txn.txID();
    await algosdk.waitForConfirmation(algod, txId, 4);

    console.log(`[chain/asa] clawback ${amount} FRONTIER from ${fromAddress} txId=${txId}`);
    return txId;
  } catch (err) {
    console.error(`[chain/asa] clawbackAscendAsa failed for ${fromAddress}:`, err);
    return null;
  }
}

// ── ASA Transfer ──────────────────────────────────────────────────────────────

export async function transferAsa(
  toAddress: string,
  amount: number,
  {
    assetId,
    note,
    onSubmitted,
  }: {
    assetId?: AssetId;
    note?: string;
    onSubmitted?: (submission: {
      txId: string;
      firstValidRound: number;
      lastValidRound: number;
    }) => Promise<void>;
  } = {}
): Promise<string> {
  const targetId = assetId ?? _ascendAsaId;
  if (!targetId) throw new Error("[chain/asa] transferAsa: no ASA ID available");

  const algod   = getAlgodClient();
  const account = getAdminAccount();
  const sp      = await algod.getTransactionParams().do();
  const network = getNetwork();

  const amountUnits = Math.floor(amount * Math.pow(10, ASCEND_ASA_DECIMALS));
  const noteData    = note ?? JSON.stringify({
    game: "FRONTIER", v: 1, type: "claim",
    amt: amount, to: toAddress, ts: Date.now(), network,
  });

  const txn = algosdk.makeAssetTransferTxnWithSuggestedParamsFromObject({
    sender:         account.addr.toString(),
    receiver:       toAddress,
    amount:         amountUnits,
    assetIndex:     targetId,
    suggestedParams: sp,
    note:           new TextEncoder().encode(`ASCEND:${noteData}`),
  });

  const txId = txn.txID();
  await onSubmitted?.({
    txId,
    firstValidRound: Number(txn.firstValid),
    lastValidRound: Number(txn.lastValid),
  });

  const signed   = txn.signTxn(account.sk);
  const response = await algod.sendRawTransaction(signed).do();
  const submittedTxId = response.txid || txId;
  await algosdk.waitForConfirmation(algod, submittedTxId, 4);

  console.log(`[chain/asa] Transferred ${amount} FRONTIER to ${toAddress} txId=${submittedTxId}`);
  return submittedTxId;
}

export type AscendTransferObservation = "confirmed" | "pending" | "expired";

/**
 * Inspect a transfer before any retry. If algod no longer remembers the tx,
 * scan every round in its signed validity window before declaring it expired.
 * LocalNet has no Indexer, so block transaction IDs are the durable source.
 */
export async function inspectAscendTransfer(
  txId: string,
  firstValidRound: number,
  lastValidRound: number,
): Promise<AscendTransferObservation> {
  if (
    !Number.isSafeInteger(firstValidRound) ||
    !Number.isSafeInteger(lastValidRound) ||
    firstValidRound < 0 ||
    lastValidRound < firstValidRound
  ) {
    throw new Error("Invalid ASCEND transfer validity window");
  }

  const algod = getAlgodClient();
  try {
    const pending = await algod.pendingTransactionInformation(txId).do();
    if (Number(pending.confirmedRound ?? 0) > 0) return "confirmed";
    if (!pending.poolError) return "pending";
  } catch {
    // A missing/purged pending-pool entry is not enough to retry. Verify the
    // entire signed validity window against durable block transaction IDs.
  }

  const currentRound = Number((await algod.status().do()).lastRound);
  if (currentRound <= lastValidRound) return "pending";

  const scanThrough = Math.min(currentRound, lastValidRound);
  for (let round = firstValidRound; round <= scanThrough; round += 1) {
    const block = await algod.getBlockTxids(round).do();
    if (block.blocktxids.includes(txId)) return "confirmed";
  }

  return "expired";
}
