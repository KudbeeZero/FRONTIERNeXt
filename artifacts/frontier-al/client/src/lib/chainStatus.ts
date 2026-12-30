/**
 * What the server says about its network and how purchases are paid. Asked again until there is an answer: a page that
 * opened while the game was starting must not keep a first guess for the whole visit.
 */
import { fetchBlockchainStatus } from "@/lib/algorand";

export type ChainStatus = Awaited<ReturnType<typeof fetchBlockchainStatus>>;
const AGAIN_MS = 5_000;

export function onChainStatus(tell: (s: ChainStatus) => void): () => void {
  let live = true, timer: ReturnType<typeof setTimeout> | undefined;
  const ask = async () => {
    const s = await fetchBlockchainStatus().catch(() => null);
    if (!live) return;
    if (s && (s.network || s.adminAddress)) tell(s); else timer = setTimeout(() => void ask(), AGAIN_MS);
  };
  void ask();
  return () => { live = false; clearTimeout(timer); };
}
