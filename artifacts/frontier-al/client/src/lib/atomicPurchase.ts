/**
 * Buy land with one atomic group: the server builds it, the buyer's wallet signs
 * its two transactions, and payment, opt-in and NFT delivery confirm together or
 * not at all.
 */
import algosdk from "algosdk";
import { apiRequest } from "@/lib/queryClient";
import { signGroupedTransactionsWithActiveWallet } from "@/lib/algorand";
import { AtomicPurchaseError, type AtomicStage } from "@/lib/paymentWords";

export interface AtomicPurchaseResult {
  plotId: number;
  assetId: number;
  txId: string;
}

const toBytes = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
const toBase64 = (bytes: Uint8Array) => btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(""));

export async function buyPlotAtomically(
  playerId: string,
  parcelId: string,
  address: string,
): Promise<AtomicPurchaseResult> {
  // Each stage is named, so a failure can say truthfully whether anything was sent.
  const at = async <T,>(stage: AtomicStage, run: () => Promise<T>): Promise<T> => {
    try {
      return await run();
    } catch (error) {
      throw new AtomicPurchaseError(stage, error);
    }
  };

  const txns = await at("prepare", async () => (await (await apiRequest("POST", "/api/actions/purchase-atomic/prepare", { playerId, parcelId })).json()).txns as string[]);

  // A connected wallet signs; a local test player's account is signed for by the server.
  const signed = await at("sign", async () => {
    const decoded = txns.map((t) => algosdk.decodeUnsignedTransaction(toBytes(t)));
    return (await signGroupedTransactionsWithActiveWallet(decoded, address)).map(toBase64);
  });

  return at("submit", async () => (await apiRequest("POST", "/api/actions/purchase-atomic/submit", { playerId, parcelId, signed })).json());
}
