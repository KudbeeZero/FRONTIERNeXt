/**
 * The land purchase as one Algorand atomic group, so payment and NFT delivery
 * happen together or not at all:
 *
 *   0. buyer  → admin : price in ALGO          (buyer signs)
 *   1. buyer  → buyer : 0 of the plot NFT      (buyer signs; this is the opt-in)
 *   2. admin  → buyer : 1 of the plot NFT      (server signs)
 *
 * Pure: no network or database access.
 */
import algosdk from "algosdk";

/** Rounds the group stays valid: about three minutes on a public network. */
export const PURCHASE_VALID_ROUNDS = 60;

export interface PurchaseGroupInput {
  suggestedParams: algosdk.SuggestedParams;
  admin: algosdk.Account;
  buyer: string;
  assetId: number;
  priceMicroAlgos: number;
  plotId: number;
}

export interface PurchaseGroup {
  /** Unsigned, base64 msgpack, for the buyer to sign, in order. */
  buyerTxns: string[];
  buyerTxIds: string[];
  /** The server's half, already signed. Useless without the buyer's two. */
  adminSigned: string;
  groupId: string;
  lastValid: number;
}

const b64 = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64");

export function buildPurchaseGroup(input: PurchaseGroupInput): PurchaseGroup {
  const { admin, buyer, assetId, priceMicroAlgos, plotId } = input;
  const firstValid = BigInt(input.suggestedParams.firstValid);
  const suggestedParams = { ...input.suggestedParams, lastValid: firstValid + BigInt(PURCHASE_VALID_ROUNDS) };
  const note = new TextEncoder().encode(`FRONTIER:plot:${plotId}`);
  const adminAddress = admin.addr.toString();

  const txns = [
    algosdk.makePaymentTxnWithSuggestedParamsFromObject({
      sender: buyer, receiver: adminAddress, amount: priceMicroAlgos, note, suggestedParams,
    }),
    algosdk.makeAssetTransferTxnWithSuggestedParamsFromObject({
      sender: buyer, receiver: buyer, amount: 0, assetIndex: assetId, note, suggestedParams,
    }),
    algosdk.makeAssetTransferTxnWithSuggestedParamsFromObject({
      sender: adminAddress, receiver: buyer, amount: 1, assetIndex: assetId, note, suggestedParams,
    }),
  ];
  algosdk.assignGroupID(txns);

  return {
    buyerTxns: txns.slice(0, 2).map((t) => b64(algosdk.encodeUnsignedTransaction(t))),
    buyerTxIds: txns.slice(0, 2).map((t) => t.txID()),
    adminSigned: b64(txns[2].signTxn(admin.sk)),
    groupId: b64(txns[0].group!),
    lastValid: Number(suggestedParams.lastValid),
  };
}

/**
 * Accept the buyer's signed transactions only if they are byte-for-byte the ones
 * we prepared (the transaction id covers every field) and are actually signed.
 */
export function checkSignedByBuyer(signed: string[], expectedTxIds: string[]): Uint8Array[] {
  if (signed.length !== expectedTxIds.length) throw new Error("Expected two signed transactions");
  return signed.map((encoded, i) => {
    const bytes = new Uint8Array(Buffer.from(encoded, "base64"));
    let decoded: algosdk.SignedTransaction;
    try {
      decoded = algosdk.decodeSignedTransaction(bytes);
    } catch {
      throw new Error("Signed transaction could not be read");
    }
    if (decoded.txn.txID() !== expectedTxIds[i]) throw new Error("Signed transaction does not match this purchase");
    if (!decoded.sig && !decoded.msig && !decoded.lsig) throw new Error("Transaction is not signed");
    return bytes;
  });
}

/** microAlgos the buyer must be able to spend: price, one asset slot, two fees. */
export function buyerNeeds(priceMicroAlgos: number): number {
  return priceMicroAlgos + 100_000 + 2_000;
}
