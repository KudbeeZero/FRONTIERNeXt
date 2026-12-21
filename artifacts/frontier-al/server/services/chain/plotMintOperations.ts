/**
 * Durable plot mint operations.
 *
 * One record per plot ASA create. The transaction id and validity window are written
 * BEFORE the transaction is sent, so any process (including after a crash) can settle
 * an unknown outcome from the chain by transaction id. A partial unique index allows at
 * most one live operation (reserved, submitted or confirmed) per plot, across processes.
 *
 * Phases:
 *   reserved  - the slot is taken; nothing has been sent
 *   submitted - the signed transaction (id and window recorded) may be on the network
 *   confirmed - the chain confirmed the create; assetId may still be resolving
 *   abandoned - definitely not created (never sent, or expired unconfirmed); slot freed
 *
 * `confirmed` stays live forever: it is the permanent record that this plot has its ASA,
 * so no later process can create a second one.
 */
import { randomUUID } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import type { db as DbInstance } from "../../db";
import { plotMintOperations } from "../../db-schema";

export type MintPhase = "reserved" | "submitted" | "confirmed" | "abandoned";

export interface MintOperation {
  id: string;
  plotId: number;
  phase: MintPhase;
  createTxId: string | null;
  firstValid: number | null;
  lastValid: number | null;
  assetId: number | null;
  holder: string | null;
  lastError: string | null;
  createdAt: number;
  updatedAt: number;
}

export type BeginResult =
  | { kind: "started"; op: MintOperation }
  /** Another live operation holds the slot (another process, or an earlier unresolved one). */
  | { kind: "busy"; op: MintOperation };

export interface MintOperationStore {
  findLive(plotId: number): Promise<MintOperation | null>;
  begin(plotId: number, now: number): Promise<BeginResult>;
  recordSubmitted(id: string, tx: { txId: string; firstValid: number; lastValid: number }, now: number): Promise<void>;
  recordConfirmed(id: string, result: { assetId: number | null; holder?: string | null }, now: number): Promise<void>;
  setAsset(id: string, result: { assetId: number; holder?: string | null }, now: number): Promise<void>;
  abandon(id: string, reason: string, now: number): Promise<void>;
}

const LIVE: MintPhase[] = ["reserved", "submitted", "confirmed"];

// ── In-memory store: tests, and runs with no database. Same one-live-per-plot rule. ──────────

export function createMemoryMintOperationStore(): MintOperationStore {
  const ops = new Map<string, MintOperation>();
  const live = (plotId: number) =>
    [...ops.values()].find((o) => o.plotId === plotId && LIVE.includes(o.phase)) ?? null;
  const mustGet = (id: string): MintOperation => {
    const op = ops.get(id);
    if (!op) throw new Error(`mint operation ${id} not found`);
    return op;
  };
  return {
    async findLive(plotId) {
      return live(plotId);
    },
    async begin(plotId, now) {
      const existing = live(plotId);
      if (existing) return { kind: "busy", op: existing };
      const op: MintOperation = {
        id: randomUUID(), plotId, phase: "reserved", createTxId: null, firstValid: null, lastValid: null,
        assetId: null, holder: null, lastError: null, createdAt: now, updatedAt: now,
      };
      ops.set(op.id, op);
      return { kind: "started", op };
    },
    async recordSubmitted(id, tx, now) {
      Object.assign(mustGet(id), { phase: "submitted", createTxId: tx.txId, firstValid: tx.firstValid, lastValid: tx.lastValid, updatedAt: now });
    },
    async recordConfirmed(id, result, now) {
      Object.assign(mustGet(id), { phase: "confirmed", assetId: result.assetId, holder: result.holder ?? null, updatedAt: now });
    },
    async setAsset(id, result, now) {
      Object.assign(mustGet(id), { assetId: result.assetId, holder: result.holder ?? null, updatedAt: now });
    },
    async abandon(id, reason, now) {
      Object.assign(mustGet(id), { phase: "abandoned", lastError: reason, updatedAt: now });
    },
  };
}

// ── Database store ───────────────────────────────────────────────────────────────────────────

type Db = NonNullable<typeof DbInstance>;

function toOperation(r: typeof plotMintOperations.$inferSelect): MintOperation {
  return {
    id: r.id, plotId: r.plotId, phase: r.phase as MintPhase, createTxId: r.createTxId,
    firstValid: r.firstValid, lastValid: r.lastValid, assetId: r.assetId, holder: r.holder,
    lastError: r.lastError, createdAt: r.createdAt, updatedAt: r.updatedAt,
  };
}

export function createDbMintOperationStore(database: Db): MintOperationStore {
  const findLive = async (plotId: number): Promise<MintOperation | null> => {
    const [row] = await database
      .select()
      .from(plotMintOperations)
      .where(and(eq(plotMintOperations.plotId, plotId), inArray(plotMintOperations.phase, LIVE)))
      .limit(1);
    return row ? toOperation(row) : null;
  };

  return {
    findLive,
    async begin(plotId, now) {
      const inserted = await database
        .insert(plotMintOperations)
        .values({ id: randomUUID(), plotId, phase: "reserved", createdAt: now, updatedAt: now })
        .onConflictDoNothing()
        .returning();
      if (inserted.length > 0) return { kind: "started", op: toOperation(inserted[0]) };
      const existing = await findLive(plotId);
      if (existing) return { kind: "busy", op: existing };
      // The live row was settled between the insert and the read; the caller retries.
      return { kind: "busy", op: { id: "unknown", plotId, phase: "reserved", createTxId: null, firstValid: null, lastValid: null, assetId: null, holder: null, lastError: "slot changed during begin", createdAt: now, updatedAt: now } };
    },
    async recordSubmitted(id, tx, now) {
      await database
        .update(plotMintOperations)
        .set({ phase: "submitted", createTxId: tx.txId, firstValid: tx.firstValid, lastValid: tx.lastValid, updatedAt: now })
        .where(eq(plotMintOperations.id, id));
    },
    async recordConfirmed(id, result, now) {
      await database
        .update(plotMintOperations)
        .set({ phase: "confirmed", assetId: result.assetId, holder: result.holder ?? null, updatedAt: now })
        .where(eq(plotMintOperations.id, id));
    },
    async setAsset(id, result, now) {
      await database
        .update(plotMintOperations)
        .set({ assetId: result.assetId, holder: result.holder ?? null, updatedAt: now })
        .where(eq(plotMintOperations.id, id));
    },
    async abandon(id, reason, now) {
      await database
        .update(plotMintOperations)
        .set({ phase: "abandoned", lastError: reason.slice(0, 500), updatedAt: now })
        .where(eq(plotMintOperations.id, id));
    },
  };
}

// ── Settling a live operation ────────────────────────────────────────────────────────────────

export type LiveOperationDecision =
  /** The chain confirmed this plot's ASA. Do not create another; use this one. */
  | { kind: "exists"; assetId: number; holder?: string | null }
  /** The outcome is unknown, or another mint is in progress. Hold; never mint, never refund. */
  | { kind: "wait"; reason: string }
  /** The earlier operation definitely did not create an ASA. Minting may proceed. */
  | { kind: "proceed" };

export type TransactionObservation = "confirmed" | "pending" | "expired";

export interface SettleDeps {
  store: MintOperationStore;
  /** Settle a transaction by id and its signed validity window (never by indexer freshness). */
  inspectTransaction(txId: string, firstValid: number, lastValid: number): Promise<TransactionObservation>;
  /** The created asset id for a confirmed create, or null when it cannot be read yet. */
  resolveAssetId(txId: string, plotId: number): Promise<number | null>;
  now(): number;
  /** A reservation that never reached submission for this long was never sent. */
  reservedStaleMs?: number;
}

const RESERVED_STALE_MS = 10 * 60_000;

export async function resolveLiveOperation(op: MintOperation, deps: SettleDeps): Promise<LiveOperationDecision> {
  const now = deps.now();

  if (op.phase === "confirmed") {
    if (op.assetId != null) return { kind: "exists", assetId: op.assetId, holder: op.holder };
    return resolveConfirmedAsset(op, deps, now);
  }

  if (op.phase === "reserved") {
    const staleAfter = deps.reservedStaleMs ?? RESERVED_STALE_MS;
    if (now - op.updatedAt < staleAfter) {
      return { kind: "wait", reason: "another mint for this plot is in progress" };
    }
    // Nothing was ever submitted: the transaction id is only recorded at submission.
    await deps.store.abandon(op.id, "reservation never reached submission", now);
    return { kind: "proceed" };
  }

  // submitted
  const { createTxId, firstValid, lastValid } = op;
  if (
    createTxId == null || firstValid == null || lastValid == null ||
    !Number.isSafeInteger(firstValid) || !Number.isSafeInteger(lastValid)
  ) {
    // The identity needed to settle this is missing. Guessing could create a second ASA.
    return { kind: "wait", reason: `submitted operation ${op.id} has no usable transaction identity; needs manual review` };
  }

  const observation = await deps.inspectTransaction(createTxId, firstValid, lastValid);
  if (observation === "pending") {
    return { kind: "wait", reason: `create transaction ${createTxId} is still inside its validity window` };
  }
  if (observation === "expired") {
    await deps.store.abandon(op.id, "create transaction expired unconfirmed", now);
    return { kind: "proceed" };
  }

  // confirmed: the ASA exists whether or not an indexer can show it yet.
  await deps.store.recordConfirmed(op.id, { assetId: null }, now);
  return resolveConfirmedAsset({ ...op, phase: "confirmed", assetId: null }, deps, now);
}

async function resolveConfirmedAsset(op: MintOperation, deps: SettleDeps, now: number): Promise<LiveOperationDecision> {
  if (op.createTxId == null) {
    return { kind: "wait", reason: `confirmed operation ${op.id} has no transaction id; needs manual review` };
  }
  const assetId = await deps.resolveAssetId(op.createTxId, op.plotId);
  if (assetId == null) {
    return { kind: "wait", reason: `create ${op.createTxId} is confirmed; the asset id is not readable yet` };
  }
  await deps.store.setAsset(op.id, { assetId, holder: op.holder }, now);
  return { kind: "exists", assetId, holder: op.holder };
}
