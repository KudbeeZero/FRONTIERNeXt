/**
 * Where one copy of the local game lives. Without LOCAL_INSTANCE this is the
 * normal game on :5000. LOCAL_INSTANCE=1..9 is a second, separate game started
 * from another checkout: own ports, own chain, own accounts (.local belongs to
 * the checkout). Starting or stopping one never touches the other.
 */
export interface LocalInstance {
  name: string;
  port: number;
  pgPort: number;
  algodPort: number;
  kmdPort: number;
  relayPort: number;
  /** Folder of the chain in the Linux home directory. */
  chainHome: string;
  /** Matches this instance's wallet service, and no other's. */
  kmdPattern: string;
  /** Shell command that stops this instance's chain. */
  stopCommand: string;
}

export function localInstance(env: Record<string, string | undefined>): LocalInstance {
  const name = env.LOCAL_INSTANCE ?? "";
  if (!/^[1-9]?$/.test(name)) throw new Error("LOCAL_INSTANCE must be a number from 1 to 9");
  const shift = Number(name || 0) * 10;
  const chainHome = name ? `frontier-localnet-${name}` : "frontier-localnet";
  const kmdPattern = `${chainHome}/bin/kmd`;
  return {
    name,
    port: Number(env.LOCAL_PORT ?? 5000 + shift),
    pgPort: 5544 + shift,
    algodPort: 4001 + shift,
    kmdPort: 4002 + shift,
    relayPort: 4101 + shift,
    chainHome,
    kmdPattern,
    stopCommand: `~/${chainHome}/bin/goal node stop -d ~/${chainHome}/net/node; pkill -f "${kmdPattern}" || true`,
  };
}
