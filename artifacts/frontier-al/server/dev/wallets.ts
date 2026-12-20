/**
 * The local test wallets the launcher generates. The location is fixed: no
 * setting or request can point the server at another file.
 */
import { readFileSync } from "node:fs";
import path from "node:path";

export interface LocalAccount {
  key: string;
  name: string;
  address: string;
  mnemonic: string;
}

export function localAccounts(appDir: string = process.cwd()): LocalAccount[] {
  if (process.env.LOCAL_TEST_WALLETS !== "true") return [];
  const file = path.join(appDir, ".local", "wallets.json");
  return (JSON.parse(readFileSync(file, "utf8")) as { players: LocalAccount[] }).players;
}
