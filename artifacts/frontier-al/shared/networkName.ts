/**
 * The Algorand network's player-facing name, from the server's ALGORAND_NETWORK (localnet, testnet or
 * mainnet). Shared so the server and the client say the same thing. An unset value means testnet, the
 * same default as server/config/environment.ts.
 */
const CHAIN: Record<string, string> = { localnet: "LocalNet", testnet: "TestNet", mainnet: "MainNet" };

export function networkName(network: string | undefined): string {
  return CHAIN[network ?? "testnet"] ?? network!;
}

export function algorandNetworkLabel(network: string | undefined): string {
  return `Algorand ${networkName(network)}`;
}
