/**
 * No wallet signs for a chain other than the game server's.
 *
 * The page's node address is fixed when it is built and falls back to TestNet, while the server chooses its
 * own chain. When the two differ, a transaction built from the page's node is valid on the wrong network.
 * Every signature passes here first and is refused unless the server confirms the same genesis hash; no
 * answer is a refusal. The server is asked each time, so a restart on another chain cannot leave a stale yes.
 */
import type algosdk from "algosdk";
import { resolveApiUrl } from "@/lib/queryClient";

const TIMEOUT_MS = 10_000;
const toBase64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));

async function serverChain(): Promise<{ genesisId: string; genesisHash: string } | null> {
  try {
    const res = await fetch(resolveApiUrl("/api/blockchain/status"), { signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store" });
    const chain = (await res.json())?.chain;
    return res.ok && typeof chain?.genesisHash === "string" && chain.genesisHash ? chain : null;
  } catch {
    return null;
  }
}

export async function assertServerNetwork(txns: readonly algosdk.Transaction[]): Promise<void> {
  const chain = await serverChain();
  if (!chain) throw new Error("Could not confirm the game server's network, so nothing was signed. Try again in a moment.");
  const foreign = txns.find((t) => !t.genesisHash || toBase64(t.genesisHash) !== chain.genesisHash);
  if (foreign) {
    throw new Error(
      `This page is on a different network (${foreign.genesisID || "unknown"}) from the game server (${chain.genesisId}). Nothing was signed or sent.`,
    );
  }
}
