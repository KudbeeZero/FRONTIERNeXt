/**
 * Local test players have no wallet app, so the development server signs for
 * them. Its signing route exists only on a local server, and signs only
 * transactions sent by that test account.
 */
import algosdk from "algosdk";
import { apiRequest } from "@/lib/queryClient";
import { devSessionActive, devSessionAddress } from "@/lib/devSession";

const toBytes = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
const toBase64 = (bytes: Uint8Array) => btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(""));

async function sign(txns: algosdk.Transaction[]): Promise<Uint8Array[]> {
  const address = devSessionAddress();
  const state = await (await apiRequest("GET", "/api/dev/tools/state")).json();
  const account = (state.accounts as { key: string; address: string }[]).find((a) => a.address === address);
  if (!account) throw new Error("This test player has no local wallet. Switch to a local player in the dev panel.");
  const res = await apiRequest("POST", "/api/dev/tools/sign", {
    account: account.key,
    txns: txns.map((t) => toBase64(algosdk.encodeUnsignedTransaction(t))),
  });
  return ((await res.json()).signed as string[]).map(toBytes);
}

/** The signer to use when no wallet is connected, if this is a test session. */
export function localTestSigner(): ((txns: algosdk.Transaction[]) => Promise<Uint8Array[]>) | null {
  return devSessionActive() ? sign : null;
}
