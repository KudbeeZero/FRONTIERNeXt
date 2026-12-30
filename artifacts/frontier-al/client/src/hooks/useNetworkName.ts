import { ALPHA_MODE } from "@/lib/devSession";
import { useSyncExternalStore } from "react";
import { onChainStatus } from "@/lib/chainStatus";
import { networkName } from "@/lib/purchaseMode";

let known: string | undefined;
let stop: (() => void) | null = null;
const listeners = new Set<() => void>();

const subscribe = (l: () => void) => {
  listeners.add(l);
  if (!known) stop ??= onChainStatus((s) => { known = s.network; stop = null; listeners.forEach((f) => f()); });
  return () => { listeners.delete(l); if (!listeners.size) { stop?.(); stop = null; } };
};
// Until the server has answered, a game built against a chain on this computer is not called TestNet.
const built = () => (/\/\/(127\.0\.0\.1|localhost)[:/]/.test(import.meta.env.VITE_ALGOD_URL ?? "") ? "localnet" : undefined);
// The private alpha uses no blockchain at all.
const read = () => ALPHA_MODE ? "Private alpha" : networkName(known ?? built());

/** "LocalNet", "TestNet" or "MainNet", as the server reports it. */
export function useNetworkName(): string {
  return useSyncExternalStore(subscribe, read, read);
}
