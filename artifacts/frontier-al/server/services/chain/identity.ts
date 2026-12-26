/**
 * Which Algorand chain this server is on, by genesis hash, as its own node says.
 *
 * The browser has its own node address, set when the page is built. A page built for another network would
 * otherwise sign real transactions for that network while playing this server's game, so the client compares
 * every transaction with this answer before any wallet sees it (client/src/lib/networkGuard.ts).
 */
import { getAlgodClient } from "./client";

export interface ChainIdentity { genesisId: string; genesisHash: string }

const TIMEOUT_MS = 5_000;
let known: ChainIdentity | null = null;

/** Null while the node does not answer. A chain never changes under a running server, so one answer is kept. */
export async function chainIdentity(timeoutMs = TIMEOUT_MS): Promise<ChainIdentity | null> {
  if (known) return known;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const params = await Promise.race([
      getAlgodClient().getTransactionParams().do(),
      new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), timeoutMs); }),
    ]);
    if (!params?.genesisHash) return null;
    known = { genesisId: params.genesisID ?? "", genesisHash: Buffer.from(params.genesisHash).toString("base64") };
    return known;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Throws unless every transaction is for this server's chain. */
export async function assertOwnChain(txns: readonly { genesisHash?: Uint8Array }[]): Promise<void> {
  const own = await chainIdentity();
  if (!own) throw new Error("This server cannot confirm which network it is on, so nothing was signed");
  if (txns.some((t) => !t.genesisHash || Buffer.from(t.genesisHash).toString("base64") !== own.genesisHash)) {
    throw new Error(`That transaction is for another network, not ${own.genesisId}. Nothing was signed`);
  }
}

/** Tests only. */
export function resetChainIdentity(): void { known = null; }
