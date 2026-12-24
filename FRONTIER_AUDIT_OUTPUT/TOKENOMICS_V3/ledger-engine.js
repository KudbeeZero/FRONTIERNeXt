// ledger-engine.js — FRONTIER Tokenomics V3 Double-Entry Accounting Engine
// Uses integer micro-units (6 decimals). Independent circulating tracking.
// No floating-point currency. No Math.round in conservation.

const MICRO = 1000000; // 6 decimal places

function toMicro(amount) { return Math.round(amount * MICRO); }

class Ledger {
  constructor() {
    this.accounts = new Map();
    this.journal = [];
    this.seq = 0;
    this.idempotencyKeys = new Set();
  }

  createAccount(id, type, currency) {
    if (this.accounts.has(id)) throw new Error(`Account ${id} exists`);
    this.accounts.set(id, { id, type, currency, balance: 0n });
    return id;
  }

  getBalance(id) { return this.accounts.get(id).balance; }

  post(tx) {
    // tx: { id, day, currency, debit, credit, amount (BigInt), category, playerId?, assetId?, scenario, ruleset }
    if (tx.idempotencyKey && this.idempotencyKeys.has(tx.idempotencyKey)) {
      throw new Error(`DUPLICATE_IDEMPOTENCY_KEY: ${tx.idempotencyKey} in tx ${tx.id}`);
    }
    const da = this.accounts.get(tx.debit);
    const ca = this.accounts.get(tx.credit);
    if (!da || !ca) throw new Error(`Unknown account in tx ${tx.id}`);
    if (da.currency !== tx.currency || ca.currency !== tx.currency) throw new Error(`Currency mismatch in tx ${tx.id}`);
    if (tx.amount <= 0n) throw new Error(`Non-positive amount in tx ${tx.id}`);
    // Double-entry: debit increases... actually for assets: debit increases, credit decreases
    // We use: debit account loses, credit account gains (for transfers)
    // For issuance: credit from "authorized_issuance" (source), debit to player (dest)
    da.balance -= tx.amount;
    ca.balance += tx.amount;
    this.journal.push({ ...tx, seq: this.seq++, posted: true });
    if (tx.idempotencyKey) this.idempotencyKeys.add(tx.idempotencyKey);
    // Invariant: no negative without explicit liability
    if (da.balance < 0n && !da.type.includes("issuance") && !da.type.includes("liability")) {
      throw new Error(`NEGATIVE_BALANCE: ${tx.debit} = ${da.balance} in tx ${tx.id}`);
    }
    return tx.id;
  }

  // Independent reconciliation: replay journal from zero
  replay() {
    const balances = new Map();
    for (const [id, a] of this.accounts) balances.set(id, 0n);
    for (const tx of this.journal) {
      balances.set(tx.debit, balances.get(tx.debit) - tx.amount);
      balances.set(tx.credit, balances.get(tx.credit) + tx.amount);
    }
    let mismatch = false;
    for (const [id, a] of this.accounts) {
      if (a.balance !== balances.get(id)) {
        mismatch = true;
        console.error(`REPLAY_MISMATCH: ${id} actual=${a.balance} replayed=${balances.get(id)}`);
      }
    }
    return !mismatch;
  }

  // Sum all player balances independently
  sumPlayerBalances(playerIds) {
    let sum = 0n;
    for (const id of playerIds) {
      const a = this.accounts.get(id);
      if (a) sum += a.balance;
    }
    return sum;
  }

  // Conservation check: issued = circulating + treasury + burned + reserves
  conservationCheck(issued, burned, reserves) {
    const circulating = this.sumPlayerBalances(this.playerIds || []);
    const treasury = this.sumTreasury();
    const total = circulating + treasury + burned + reserves;
    if (total !== issued) {
      console.error(`CONSERVATION_FAIL: issued=${issued} accounted=${total} diff=${total - issued}`);
      return false;
    }
    return true;
  }

  sumTreasury() {
    let sum = 0n;
    for (const [id, a] of this.accounts) {
      if (a.type === "treasury" || a.type === "reserve") sum += a.balance;
    }
    return sum;
  }
}

module.exports = { Ledger, MICRO, toMicro };
