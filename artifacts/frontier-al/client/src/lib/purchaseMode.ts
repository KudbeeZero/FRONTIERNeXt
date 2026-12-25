/** What pressing "buy" will really do, said plainly on the button and under it. */
export interface PurchaseMode {
  /** The server takes no payment (test toggle). */
  free: boolean;
  /** Server's ALGORAND_NETWORK. */
  network: string;
}

import { networkName } from "@shared/networkName";

export { networkName };

export function purchaseButtonLabel(price: number | null, mode: PurchaseMode): string {
  if (mode.free) return "Claim free (test mode)";
  const amount = price === null ? "—" : `${price}`;
  return `Buy for ${amount} ${networkName(mode.network)} ALGO`;
}

export function purchaseNote(mode: PurchaseMode): string {
  if (mode.free) return "Simulated purchase: no ALGO is paid.";
  if (mode.network === "localnet") return "Local test chain on this computer. This ALGO has no value.";
  if (mode.network === "testnet") return "TestNet: test ALGO with no real value.";
  return "Real ALGO will leave your wallet.";
}
