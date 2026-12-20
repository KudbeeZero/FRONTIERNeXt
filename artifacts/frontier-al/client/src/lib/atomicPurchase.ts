/**
 * Buy land with one atomic group: the server builds it, the buyer's wallet signs
 * its two transactions, and payment, opt-in and NFT delivery confirm together or
 * not at all.
 */
import algosdk from "algosdk";
import { apiRequest } from "@/lib/queryClient";
import { signGroupedTransactionsWithActiveWallet, hasRegisteredSigner } from "@/lib/algorand";
import { devSessionActive } from "@/lib/devSession";

export interface AtomicPurchaseResult {
  plotId: number;
  assetId: number;
  txId: string;
}

const toBytes = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
const toBase64 = (bytes: Uint8Array) => btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(""));

/**
 * Local test accounts have no wallet app; the development server signs for them.
 * That endpoint only exists on a local server.
 */
async function signAsLocalTestAccount(address: string, txns: string[]): Promise<string[]> {
  const state = await (await apiRequest("GET", "/api/dev/tools/state")).json();
  const account = (state.accounts as { key: string; address: string }[]).find((a) => a.address === address);
  if (!account) throw new Error("This test player has no local wallet. Switch to a local player in the dev panel.");
  const res = await apiRequest("POST", "/api/dev/tools/sign", { account: account.key, txns });
  return (await res.json()).signed;
}

export async function buyPlotAtomically(
  playerId: string,
  parcelId: string,
  address: string,
): Promise<AtomicPurchaseResult> {
  const prepared = await (await apiRequest("POST", "/api/actions/purchase-atomic/prepare", { playerId, parcelId })).json();
  const txns: string[] = prepared.txns;

  let signed: string[];
  if (devSessionActive() && !hasRegisteredSigner()) {
    signed = await signAsLocalTestAccount(address, txns);
  } else {
    const decoded = txns.map((t) => algosdk.decodeUnsignedTransaction(toBytes(t)));
    signed = (await signGroupedTransactionsWithActiveWallet(decoded, address)).map(toBase64);
  }

  return (await apiRequest("POST", "/api/actions/purchase-atomic/submit", { playerId, parcelId, signed })).json();
}
