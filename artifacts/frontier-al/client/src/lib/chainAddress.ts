import algosdk from "algosdk";

/**
 * True only for a real Algorand address. The wallet-free dev session reports a
 * placeholder identity (e.g. "DEV-TEST-COMMANDER") as its address; anything that
 * would build or submit a transaction must check this first.
 */
export function isChainAddress(address: string | null | undefined): address is string {
  return typeof address === "string" && address.length > 0 && algosdk.isValidAddress(address);
}
