import { useEffect, useState } from "react";
import { fetchBlockchainStatus } from "@/lib/algorand";
import { networkName } from "@/lib/purchaseMode";

let pending: ReturnType<typeof fetchBlockchainStatus> | null = null;

/** "LocalNet", "TestNet" or "MainNet", as the server reports it. */
export function useNetworkName(): string {
  const [name, setName] = useState(() => networkName(undefined));
  useEffect(() => {
    let live = true;
    (pending ??= fetchBlockchainStatus()).then((status) => live && setName(networkName(status.network)));
    return () => { live = false; };
  }, []);
  return name;
}
