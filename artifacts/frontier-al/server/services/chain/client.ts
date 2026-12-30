/**
 * server/services/chain/client.ts
 *
 * Algorand client factory for the FRONTIER Chain Service.
 * Single source of truth for algod/indexer configuration.
 * No route logic, no game logic — only client construction.
 */

import { isAlpha } from "../../alpha/mode";
import algosdk from "algosdk";
import type { ChainNetwork } from "./types";

// ── Algorand RPC Diagnostics ─────────────────────────────────────────────────
const _rpcTimings: Record<string, { count: number; totalTimeMs: number; maxTimeMs: number; errorCount: number }> = {};
const SLOW_RPC_THRESHOLD_MS = 2000; // Log warnings for RPC calls taking >2s

/**
 * Wrap an Algorand RPC call with timing diagnostics.
 */
async function withRpcTiming<T>(
  operation: string,
  fn: () => Promise<T>
): Promise<T> {
  if (!_rpcTimings[operation]) {
    _rpcTimings[operation] = { count: 0, totalTimeMs: 0, maxTimeMs: 0, errorCount: 0 };
  }
  _rpcTimings[operation].count++;

  const start = Date.now();
  try {
    const result = await fn();
    const duration = Date.now() - start;
    _rpcTimings[operation].totalTimeMs += duration;
    if (duration > _rpcTimings[operation].maxTimeMs) {
      _rpcTimings[operation].maxTimeMs = duration;
    }

    // Log slow RPC calls
    if (duration > SLOW_RPC_THRESHOLD_MS) {
      console.warn(
        `[algorand] SLOW RPC: ${operation} took ${duration}ms ` +
        `(avg: ${(_rpcTimings[operation].totalTimeMs / _rpcTimings[operation].count).toFixed(0)}ms, ` +
        `max: ${_rpcTimings[operation].maxTimeMs}ms)`
      );
    }

    return result;
  } catch (err) {
    _rpcTimings[operation].errorCount++;
    const duration = Date.now() - start;
    console.error(
      `[algorand] RPC ERROR: ${operation} failed after ${duration}ms:`,
      err instanceof Error ? err.message : err
    );
    throw err;
  }
}

/**
 * Log aggregate Algorand RPC timing stats.
 */
export function logAlgorandRpcStats(): void {
  const entries = Object.entries(_rpcTimings).filter(([, stats]) => stats.count > 0);
  if (entries.length === 0) return;

  console.log("[algorand] RPC timing stats:");
  for (const [operation, stats] of entries) {
    const avg = stats.totalTimeMs / stats.count;
    console.log(
      `  ${operation}: calls=${stats.count}, avg=${avg.toFixed(0)}ms, ` +
      `max=${stats.maxTimeMs}ms, errors=${stats.errorCount}`
    );
  }
}

// Log RPC stats every 120 seconds
setInterval(() => {
  logAlgorandRpcStats();
}, 120_000);

export function assertChainConfig(): void {
  const isProd = process.env.NODE_ENV === 'production';

  // PUBLIC_BASE_URL can be derived from REPLIT_DOMAINS in dev
  if (!process.env.PUBLIC_BASE_URL && process.env.REPLIT_DOMAINS) {
    const domains = process.env.REPLIT_DOMAINS.split(',')[0].trim();
    process.env.PUBLIC_BASE_URL = `https://${domains}`;
    console.log(`[FRONTIER] PUBLIC_BASE_URL auto-set from REPLIT_DOMAINS: ${process.env.PUBLIC_BASE_URL}`);
  }

  // A scheme-less PUBLIC_BASE_URL (e.g. "frontierprotocol.app" instead of
  // "https://frontierprotocol.app") silently breaks every NFT/faction/weapon
  // metadata URL built from it — every call site in routes.ts just does
  // `${baseUrl}/...`, so wallets end up with an `image`/`external_url` that
  // has no protocol and won't resolve. Normalize once here, at the single
  // point every route reads from, rather than patching each call site.
  if (process.env.PUBLIC_BASE_URL && !/^https?:\/\//i.test(process.env.PUBLIC_BASE_URL)) {
    const fixed = `https://${process.env.PUBLIC_BASE_URL}`;
    console.warn(`[FRONTIER] PUBLIC_BASE_URL was missing a scheme ("${process.env.PUBLIC_BASE_URL}") — normalized to "${fixed}".`);
    process.env.PUBLIC_BASE_URL = fixed;
  }

  const alwaysRequired = ['DATABASE_URL', 'SESSION_SECRET', 'PUBLIC_BASE_URL'];
  const chainRequired = ['ALGORAND_ADMIN_MNEMONIC', 'ALGORAND_ADMIN_ADDRESS'];

  const missingCore = alwaysRequired.filter(k => !process.env[k]);
  if (missingCore.length > 0) {
    throw new Error(`[FRONTIER] Missing required secrets: ${missingCore.join(', ')}`);
  }

  // The private alpha runs without any blockchain key, on purpose.
  const missingChain = isAlpha() ? [] : chainRequired.filter(k => !process.env[k]);
  if (isAlpha()) {
    console.log('[FRONTIER] Private alpha: no blockchain account; nothing can be sent or minted.');
  } else if (missingChain.length > 0) {
    // Admin-wallet chain actions are deferred for TestNet deployments. The
    // game may boot without this wallet there; any supplied-but-incomplete
    // credentials still fail closed, and MainNet still requires both values.
    const walletlessTestnet =
      process.env.ALGORAND_NETWORK === 'testnet' &&
      !process.env.ALGORAND_ADMIN_MNEMONIC &&
      !process.env.ALGORAND_ADMIN_ADDRESS;

    if (isProd && !walletlessTestnet) {
      throw new Error(`[FRONTIER] Missing required secrets: ${missingChain.join(', ')}`);
    }
    const context = walletlessTestnet
      ? 'walletless TestNet; chain-admin features disabled'
      : 'blockchain features disabled';
    console.warn(`[FRONTIER] WARNING: Missing chain secrets (${context}): ${missingChain.join(', ')}`);
  } else {
    // Fail fast: chain creds are present, so the admin account MUST derive. A
    // malformed ALGORAND_ADMIN_MNEMONIC otherwise leaves getAdminAddress() empty
    // and the payment verifier silently rejects every payment (receiver !== "").
    // Surface it at boot instead of as confusing 402s in production.
    let derivedAdmin = '';
    try {
      derivedAdmin = getAdminAccount().addr.toString();
    } catch (err) {
      const msg = `[FRONTIER] ALGORAND_ADMIN_MNEMONIC is set but the admin account could not be derived: ${err instanceof Error ? err.message : String(err)}`;
      if (isProd) throw new Error(msg);
      console.warn(`WARNING: ${msg}`);
    }
    const expectedAdmin = process.env.ALGORAND_ADMIN_ADDRESS;
    if (derivedAdmin && expectedAdmin && derivedAdmin !== expectedAdmin) {
      const msg = `[FRONTIER] Derived admin address ${derivedAdmin} does not match ALGORAND_ADMIN_ADDRESS ${expectedAdmin}`;
      if (isProd) throw new Error(msg);
      console.warn(`WARNING: ${msg}`);
    }
  }

  const network = process.env.ALGORAND_NETWORK;
  if (!network) {
    if (isProd) {
      throw new Error('[FRONTIER] ALGORAND_NETWORK must be set explicitly in production. Set to "mainnet" or "testnet".');
    }
    console.warn('[FRONTIER] WARNING: ALGORAND_NETWORK not set. Defaulting to testnet.');
  } else {
    console.log(`[FRONTIER] Network: ${network}`);
  }

  if (process.env.ASCEND_ASA_ID) {
    const parsed = Number(process.env.ASCEND_ASA_ID);
    if (!Number.isInteger(parsed) || parsed <= 0) {
      throw new Error(
        `[FRONTIER] ASCEND_ASA_ID env var is set but invalid: "${process.env.ASCEND_ASA_ID}". ` +
        `Must be a positive integer (the Algorand ASA asset ID).`
      );
    }
    console.log(`[FRONTIER] ASCEND ASA pinned to ${parsed}`);
  }
}

// Override with env vars to switch networks without code changes.
const ALGOD_URL     = process.env.ALGOD_URL     ?? "https://testnet-api.algonode.cloud";
const INDEXER_URL   = process.env.INDEXER_URL   ?? "https://testnet-idx.algonode.cloud";
const ALGOD_TOKEN   = process.env.ALGOD_TOKEN   ?? "";
const INDEXER_TOKEN = process.env.INDEXER_TOKEN ?? "";

// algosdk replaces the URL's port with its port argument, and "" means the
// default port, so a local node's port has to be passed again.
const portOf = (url: string) => new URL(url).port;

// Lazily constructed singletons — avoids constructing clients if blockchain
// features are disabled (e.g. test environments without ALGORAND_ADMIN_MNEMONIC).
let _algodClient:   algosdk.Algodv2  | null = null;
let _indexerClient: algosdk.Indexer  | null = null;

export function getAlgodClient(): algosdk.Algodv2 {
  if (!_algodClient) {
    _algodClient = new algosdk.Algodv2(ALGOD_TOKEN, ALGOD_URL, portOf(ALGOD_URL));
  }
  return _algodClient;
}

export function getIndexerClient(): algosdk.Indexer {
  if (!_indexerClient) {
    _indexerClient = new algosdk.Indexer(INDEXER_TOKEN, INDEXER_URL, portOf(INDEXER_URL));
  }
  return _indexerClient;
}

/**
 * A token's on-chain parameters. LocalNet has no indexer, so ask the node there;
 * elsewhere this stays on the indexer as before.
 */
export async function lookupAssetParams(assetId: number): Promise<any> {
  const found: any = getNetwork() === "localnet"
    ? await getAlgodClient().getAssetByID(assetId).do()
    : await getIndexerClient().lookupAssetByID(assetId).do();
  return found?.asset?.params ?? found?.params ?? found;
}

export function getNetwork(): ChainNetwork {
  const raw = process.env.ALGORAND_NETWORK ?? "testnet";
  if (raw === "mainnet" || raw === "localnet" || raw === "testnet") return raw;
  console.warn(`[chain/client] Unknown ALGORAND_NETWORK="${raw}", defaulting to testnet`);
  return "testnet";
}

/**
 * Retrieve and memoize the admin Algorand account from ALGORAND_ADMIN_MNEMONIC.
 * Throws if the env var is not set.
 */
let _adminAccount: algosdk.Account | null = null;

export function getAdminAccount(): algosdk.Account {
  if (_adminAccount) return _adminAccount;
  const mnemonic = process.env.ALGORAND_ADMIN_MNEMONIC;
  if (!mnemonic) throw new Error("[chain/client] ALGORAND_ADMIN_MNEMONIC not set");
  _adminAccount = algosdk.mnemonicToSecretKey(mnemonic);

  const expected = process.env.ALGORAND_ADMIN_ADDRESS;
  if (expected && _adminAccount.addr.toString() !== expected) {
    console.warn(
      `[chain/client] Admin address mismatch: derived=${_adminAccount.addr.toString()} expected=${expected}`
    );
  }
  return _adminAccount;
}

export function getAdminAddress(): string {
  try {
    return getAdminAccount().addr.toString();
  } catch {
    return process.env.ALGORAND_ADMIN_ADDRESS ?? "";
  }
}

export async function getAdminBalance(ascendAsaId?: number | null): Promise<{ algo: number; ascendAsa: number }> {
  try {
    const account     = getAdminAccount();
    const algod       = getAlgodClient();
    const accountInfo = await withRpcTiming("accountInformation", () =>
      algod.accountInformation(account.addr.toString()).do()
    );
    const algoBalance = Number(accountInfo.amount) / 1_000_000;

    let ascendAsa = 0;
    if (ascendAsaId) {
      const assets: any[] = (accountInfo as any).assets ?? [];
      const assetEntry = Array.isArray(assets)
        ? assets.find((a: any) => Number(a.assetId ?? a["asset-id"] ?? a.assetIndex) === ascendAsaId)
        : undefined;
      if (assetEntry) {
        ascendAsa = Number(assetEntry.amount ?? 0) / 1_000_000;
      }
    }

    return { algo: algoBalance, ascendAsa };
  } catch (err) {
    console.error("[chain/client] getAdminBalance failed:", err);
    return { algo: 0, ascendAsa: 0 };
  }
}
