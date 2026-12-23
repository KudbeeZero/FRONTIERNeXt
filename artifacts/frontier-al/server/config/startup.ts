/** Refuse to boot a configuration that mixes environments. */
import { sql } from "drizzle-orm";
import { db } from "../db";
import { appEnv, environmentErrors, publicChainError } from "./environment";
import { getAlgodClient } from "../services/chain/client";
import { shouldInitializeChainClients } from "../services/chain/workerPolicy";

export async function assertEnvironment(): Promise<void> {
  const errors = environmentErrors();
  if (errors.length) throw new Error(`[environment] ${errors.join("; ")}`);

  if (process.env.ALGORAND_NETWORK === "localnet" && shouldInitializeChainClients()) {
    const params = await getAlgodClient().getTransactionParams().do();
    const refused = publicChainError(params.genesisID ?? "");
    if (refused) throw new Error(`[environment] ${refused}`);
  }

  const name = appEnv();
  if (!name || !db) return;
  // The first boot claims the database; any other environment is then refused.
  await db.execute(sql`INSERT INTO environment_stamp (id, app_env) VALUES (1, ${name}) ON CONFLICT DO NOTHING`);
  const stamp = await db.execute(sql`SELECT app_env FROM environment_stamp WHERE id = 1`);
  const owner = (stamp.rows[0] as { app_env: string }).app_env;
  if (owner !== name) {
    throw new Error(`[environment] this database belongs to the "${owner}" environment, not "${name}"`);
  }
}
