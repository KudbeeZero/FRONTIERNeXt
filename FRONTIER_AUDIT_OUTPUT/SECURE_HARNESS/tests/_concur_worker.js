// Child process for cross-process concurrency validation using the actual
// PolicyEngine budget methods. No business logic is duplicated here — the
// worker calls engine.budgets.reserveIdempotent() / consume() / release()
// directly against a shared budget id "bud-1".
//
// Env:
//   FRONTIER_CONCUR_DIR   shared SQLite directory (all workers use the same)
//   FRONTIER_WORKER_ID    unique worker identifier (for reporting only)
//   FRONTIER_ACTION       reserve | consume | release | balance
//   FRONTIER_AMOUNT       amount to reserve (default 600)
//   FRONTIER_RESERVATION  reservation id for consume/release
//   FRONTIER_TXID         transaction id for idempotent reserve (default worker id)

"use strict";

const path = require("path");
const { PolicyEngine } = require("../engine/policy-engine");
const { createStorageBackend } = require("../engine/storage");

const dir = process.env.FRONTIER_CONCUR_DIR;
const workerId = process.env.FRONTIER_WORKER_ID;
const action = process.env.FRONTIER_ACTION || "reserve";
const amount = parseInt(process.env.FRONTIER_AMOUNT || "600", 10);
const reservationId = process.env.FRONTIER_RESERVATION;
const txId = process.env.FRONTIER_TXID || workerId;
const BUDGET_ID = "bud-1";

if (!dir || !workerId) {
  console.error("Missing FRONTIER_CONCUR_DIR or FRONTIER_WORKER_ID");
  process.exit(1);
}

const engine = new PolicyEngine({
  storage: createStorageBackend("transactional", dir),
});

let result = { workerId, action, ok: false, detail: null, error: null };

try {
  const budget = engine.budgets._b._get(BUDGET_ID);
  if (!budget) throw new Error("budget_not_found: " + BUDGET_ID);

  switch (action) {
    case "reserve": {
      const res = engine.budgets.reserveIdempotent(BUDGET_ID, amount, txId);
      result.ok = true;
      result.detail = {
        reservationId: res.id,
        amount: res.amount,
        txId: res.txId,
      };
      break;
    }
    case "consume": {
      if (!reservationId) throw new Error("missing reservation id");
      const out = engine.budgets.consume(reservationId);
      result.ok = true;
      result.detail = out;
      break;
    }
    case "release": {
      if (!reservationId) throw new Error("missing reservation id");
      const out = engine.budgets.release(reservationId);
      result.ok = true;
      result.detail = out;
      break;
    }
    case "balance": {
      const b = engine.budgets._b._get(BUDGET_ID);
      result.ok = true;
      result.detail = {
        total: b.total,
        reserved: b.reserved,
        consumed: b.consumed,
        remaining: b.hardLimit - b.reserved - b.consumed,
      };
      break;
    }
    default:
      throw new Error("unknown action: " + action);
  }
} catch (e) {
  result.error = e.message;
}

engine._storage.close(true);
console.log(JSON.stringify(result));
