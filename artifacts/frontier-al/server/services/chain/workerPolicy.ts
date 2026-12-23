/**
 * Keep chain-backed and financial background work disabled in the isolated
 * local Genesis preview. Normal environments retain the existing behavior.
 */
export function isGenesisPreviewSafeMode(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.FRONTIER_GENESIS_PREVIEW_SAFE_MODE === "true";
}

export function shouldInitializeChainClients(env: NodeJS.ProcessEnv = process.env): boolean {
  return !isGenesisPreviewSafeMode(env);
}

export function shouldRunBackgroundFinancialWorkers(env: NodeJS.ProcessEnv = process.env): boolean {
  return !isGenesisPreviewSafeMode(env) && env.FRONTIER_DISABLE_FINANCIAL_WORKERS !== "true";
}
