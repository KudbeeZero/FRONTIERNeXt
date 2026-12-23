// FRONTIER Secure Token Harness — Policy Engine with Storage Abstraction
//
// Executable policy engine + deterministic accounting invariants.
// Supports two storage backends:
//   - MemoryStorageBackend (prototype, in-memory Maps) — default, backward compatible
//   - FileStorageBackend (disposable local JSON files) — survives process restart
//
// Security domains:
//   A. Authentication & capability tokens
//   B. AI inference & compute budgets
//   C. ASCEND economic currency
//
// Constraints: read-only simulation. No signing, no on-chain calls, no secrets,
// no production DB access, no real transactions.

"use strict";

const crypto = require("crypto");
const {
  MemoryStorageBackend,
  FileStorageBackend,
  createStorageBackend,
} = require("./storage");

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 1. TYPES / DOMAIN MODEL
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

const DOMAIN = {
  AUTH: "auth",
  AI: "ai",
  ECONOMY: "economy",
};

const TOKEN_KIND = {
  SESSION: "session",
  CAPABILITY: "capability",
  BUDGET: "budget",
  DELEGATION: "delegation",
};

const TX_STATUS = {
  REQUESTED: "requested",
  VALIDATED: "validated",
  RESERVED: "reserved",
  AUTHORIZED: "authorized",
  SUBMITTED: "submitted",
  CONFIRMED: "confirmed",
  RECONCILED: "reconciled",
  REJECTED: "rejected",
  EXPIRED: "expired",
  MANUAL_REVIEW: "manual_review",
};

const MICRO_PER_ASCEND = 1_000_000;

function micro(ascend) { return Math.round(ascend * MICRO_PER_ASCEND); }
function ascend(micro) { return micro / MICRO_PER_ASCEND; }

function now() { return Date.now(); }

function id(prefix) { return prefix + ":" + crypto.randomBytes(8).toString("hex"); }

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 2. STORAGE-AWARE STORE BASE
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

// A store wraps a storage collection. When storage is provided, writes go to
// the collection (auto-dirty-tracked by FileStorageBackend). When storage is
// absent, a local Map is used (prototype mode).
class Store {
  constructor(storage, collectionName) {
    this._storage = storage;
    this._collectionName = collectionName;
    this._map = null; // prototype-mode fallback
    if (storage) {
      this._col = storage.collection(collectionName);
    } else {
      this._col = null;
      this._map = new Map();
    }
  }

  _insert(id, item) {
    if (this._col) { this._col.insert(id, item); return item; }
    this._map.set(id, item);
    return item;
  }

  _get(id) {
    if (this._col) return this._col.get(id);
    return this._map.get(id);
  }

  _set(id, item) {
    if (this._col) { this._col.set(id, item); return item; }
    this._map.set(id, item);
    return item;
  }

  _delete(id) {
    if (this._col) return this._col.delete(id);
    return this._map.delete(id);
  }

  _all() {
    if (this._col) return this._col.all();
    return Array.from(this._map.values());
  }

  _entries() {
    if (this._col) {
      return this._col.entries ? this._col.entries() : [];
    }
    return Array.from(this._map.entries());
  }

  _size() {
    if (this._col) return this._col.size();
    return this._map.size;
  }

  // Returns a live Map view backed by this store's storage.
  // Mutations via set() are written through to the underlying storage.
  _liveMap() {
    if (this._map) return this._map;
    const store = this;
    return new Proxy({}, {
      get(target, prop) {
        switch (prop) {
          case 'size': return () => store._size();
          case 'get': return (id) => store._get(id);
          case 'set': return (id, item) => { store._set(id, item); return true; };
          case 'has': return (id) => store._has(id);
          case 'delete': return (id) => store._delete(id);
          case 'entries': return () => store._entries();
          case 'forEach': return (fn) => {
            for (const [k, v] of store._entries()) fn(v, k, target);
          };
          case Symbol.iterator: return function*() {
            for (const [k, v] of store._entries()) yield [k, v];
          };
          default: return undefined;
        }
      }
    });
  }

  _find(predicate) {
    if (this._col) return this._col.find(predicate);
    return Array.from(this._map.values()).filter(predicate);
  }

  _has(id) {
    if (this._col) return this._col.get(id) !== undefined;
    return this._map.has(id);
  }

  // Execute fn inside an atomic storage transaction when the backing
  // collection supports beginTransaction() (SqliteStorageBackend). For
  // backends without transaction support (MemoryCollection, FileStorage)
  // the function runs directly — single-process, no cross-process
  // concurrency to isolate against.
  _tx(fn) {
    if (this._col && typeof this._col.beginTransaction === "function") {
      const tx = this._col.beginTransaction();
      try {
        const result = fn();
        tx.commit();
        return result;
      } catch (e) {
        try { tx.rollback(); } catch {}
        throw e;
      }
    }
    return fn();
  }
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 3. IDENTITIES
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

class IdentityStore {
  constructor(storage) {
    this._s = new Store(storage, "identities.agents");
    this._p = new Store(storage, "identities.players");
    this._rev = new Store(storage, "revocations");
  }

  registerAgent(agentId, type = "ai") {
    if (this._s._has(agentId)) throw new Error("agent_exists");
    return this._s._insert(agentId, { id: agentId, type, createdAt: now(), active: true });
  }

  registerPlayer(playerId, address) {
    if (this._p._has(playerId)) throw new Error("player_exists");
    return this._p._insert(playerId, { id: playerId, address, createdAt: now(), active: true });
  }

  isActive(subjectId) {
    const a = this._s._get(subjectId);
    if (a) return a.active;
    const p = this._p._get(subjectId);
    if (p) return p.active;
    return false;
  }

  deactivate(subjectId) {
    const a = this._s._get(subjectId);
    if (a) { a.active = false; this._s._set(subjectId, a); return true; }
    const p = this._p._get(subjectId);
    if (p) { p.active = false; this._p._set(subjectId, p); return true; }
    return false;
  }

  // Backward-compatible Map views
  get agents() {
    return this._s._liveMap();
  }
  get players() {
    return this._p._liveMap();
  }

  agentsSize() { return this._s._size(); }
  playersSize() { return this._p._size(); }
  revocationsSize() { return this._rev._size(); }
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 4. PERMISSIONS (deny-by-default, scoped, audience-restricted)
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

class PermissionStore {
  constructor(storage) {
    this._g = new Store(storage, "permissions.grants");
    this._bySubject = new Store(storage, "permissions.bySubject");
  }

  grant({ subjectId, domain, resource, action, audience = [], conditions = {}, ttlMs = null }) {
    const grantId = id("perm");
    const grantedAt = now();
    const expiresAt = ttlMs != null ? grantedAt + ttlMs : null;
    const grant = { id: grantId, subjectId, domain, resource, action, audience, conditions, grantedAt, expiresAt, active: true };
    this._g._insert(grantId, grant);
    this._addToSubjectIndex(subjectId, grantId);
    return grant;
  }

  _addToSubjectIndex(subjectId, grantId) {
    let entry = this._bySubject._get(subjectId);
    if (!entry) { entry = { subjectId, grantIds: [] }; this._bySubject._insert(subjectId, entry); }
    if (!entry.grantIds.includes(grantId)) entry.grantIds.push(grantId);
    this._bySubject._set(subjectId, entry);
  }

  _removeFromSubjectIndex(subjectId, grantId) {
    const entry = this._bySubject._get(subjectId);
    if (!entry) return;
    entry.grantIds = entry.grantIds.filter(g => g !== grantId);
    this._bySubject._set(subjectId, entry);
  }

  revoke(subjectId, domain, resource, action) {
    const ids = this._subjectGrantIds(subjectId);
    let revoked = 0;
    for (const gid of ids) {
      const g = this._g._get(gid);
      if (g && g.active && g.domain === domain && g.resource === resource && g.action === action) {
        g.active = false;
        this._g._set(gid, g);
        revoked++;
      }
    }
    return revoked;
  }

  revokeAll(subjectId) {
    const ids = this._subjectGrantIds(subjectId);
    let revoked = 0;
    for (const gid of ids) {
      const g = this._g._get(gid);
      if (g && g.active) { g.active = false; this._g._set(gid, g); revoked++; }
    }
    return revoked;
  }

  _subjectGrantIds(subjectId) {
    const entry = this._bySubject._get(subjectId);
    return entry ? entry.grantIds : [];
  }

  check(subjectId, domain, resource, action, audience = [], options = {}) {
    const ids = this._subjectGrantIds(subjectId);
    if (!ids) return false;
    const nowTs = now();
    const allowTestGrants = options.allowTestGrants === true;
    for (const gid of ids) {
      const g = this._g._get(gid);
      if (!g || !g.active) continue;
      // Test-mode grants are never honored outside test mode.
      // This is defense-in-depth: even if test-mode data is copied into
      // normal-mode storage, normal operation rejects synthetic grants.
      if (g.source === "test" && !allowTestGrants) continue;
      if (g.domain !== domain || g.resource !== resource || g.action !== action) continue;
      if (g.expiresAt && nowTs >= g.expiresAt) continue;
      if (g.audience.length > 0 && !audience.some(a => g.audience.includes(a))) continue;
      return true;
    }
    return false;
  }

  listActive(subjectId) {
    const ids = this._subjectGrantIds(subjectId);
    if (!ids) return [];
    const nowTs = now();
    const out = [];
    for (const gid of ids) {
      const g = this._g._get(gid);
      if (g && g.active && (!g.expiresAt || nowTs < g.expiresAt)) out.push(g);
    }
    return out;
  }

  grantsSize() { return this._g._size(); }

  // Backward-compatible Map views
  get grants() {
    return this._g._liveMap();
  }
  get bySubject() {
    return this._bySubject._liveMap();
  }
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 5. SESSIONS & CAPABILITY TOKENS
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

class TokenStore {
  constructor(identities, permissions, storage) {
    this.identities = identities;
    this.permissions = permissions;
    this._t = new Store(storage, "tokens.tokens");
    this._bySubject = new Store(storage, "tokens.bySubject");
  }

  _addTokenToSubject(subjectId, tokenId) {
    let entry = this._bySubject._get(subjectId);
    if (!entry) { entry = { subjectId, tokenIds: [] }; this._bySubject._insert(subjectId, entry); }
    if (!entry.tokenIds.includes(tokenId)) entry.tokenIds.push(tokenId);
    this._bySubject._set(subjectId, entry);
  }

  issueSession(subjectId, audience = [], ttlMs = 7 * 24 * 60 * 60 * 1000) {
    if (!this.identities.isActive(subjectId)) throw new Error("subject_inactive");
    const tokenId = id("sess");
    const issuedAt = now();
    const token = { id: tokenId, kind: TOKEN_KIND.SESSION, subjectId, audience, issuedAt, expiresAt: issuedAt + ttlMs, active: true };
    this._t._insert(tokenId, token);
    this._addTokenToSubject(subjectId, tokenId);
    return token;
  }

  issueCapability(subjectId, domain, resource, action, audience = [], ttlMs = 24 * 60 * 60 * 1000) {
    const ids = this._subjectGrantIds(subjectId);
    let hasGrant = false;
    const nowTs = now();
    for (const gid of ids) {
      const g = this.permissions._g._get(gid);
      if (g && g.active && g.domain === domain && g.resource === resource && g.action === action
          && (!g.expiresAt || nowTs <= g.expiresAt)) { hasGrant = true; break; }
    }
    if (!hasGrant) throw new Error("no_permission_grant");
    const tokenId = id("cap");
    const issuedAt = now();
    const token = { id: tokenId, kind: TOKEN_KIND.CAPABILITY, subjectId, domain, resource, action, audience, issuedAt, expiresAt: issuedAt + ttlMs, active: true };
    this._t._insert(tokenId, token);
    this._addTokenToSubject(subjectId, tokenId);
    return token;
  }

  _subjectGrantIds(subjectId) {
    const entry = this.permissions._bySubject._get(subjectId);
    return entry ? entry.grantIds : [];
  }

  validate(tokenId, audience = []) {
    const t = this._t._get(tokenId);
    if (!t || !t.active) return { valid: false, reason: "token_not_found_or_inactive" };
    if (t.expiresAt && now() > t.expiresAt) {
      t.active = false;
      this._t._set(tokenId, t);
      return { valid: false, reason: "token_expired" };
    }
    if (t.audience.length > 0 && !audience.some(a => t.audience.includes(a))) {
      return { valid: false, reason: "audience_mismatch" };
    }
    if (!this.identities.isActive(t.subjectId)) {
      t.active = false;
      this._t._set(tokenId, t);
      return { valid: false, reason: "subject_inactive" };
    }
    return { valid: true, token: t };
  }

  revoke(tokenId) {
    const t = this._t._get(tokenId);
    if (!t || !t.active) return false;
    t.active = false;
    this._t._set(tokenId, t);
    return true;
  }

  revokeAllForSubject(subjectId) {
    const ids = this._tokenIdsForSubject(subjectId);
    let n = 0;
    for (const tid of ids) {
      const t = this._t._get(tid);
      if (t && t.active) { t.active = false; this._t._set(tid, t); n++; }
    }
    return n;
  }

  _tokenIdsForSubject(subjectId) {
    const entry = this._bySubject._get(subjectId);
    return entry ? entry.tokenIds : [];
  }

  listActive(subjectId) {
    const ids = this._tokenIdsForSubject(subjectId);
    if (!ids) return [];
    const nowTs = now();
    return ids.map(id => this._t._get(id)).filter(t => t && t.active && (!t.expiresAt || nowTs <= t.expiresAt));
  }

  tokensSize() { return this._t._size(); }

  // Backward-compatible Map views
  get tokens() {
    return this._t._liveMap();
  }
  get bySubject() {
    return this._bySubject._liveMap();
  }
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 6. RESOURCE GOVERNANCE (atomic budget reservations)
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

class BudgetStore {
  constructor(storage) {
    this._b = new Store(storage, "budgets.budgets");
    this._r = new Store(storage, "budgets.reservations");
    this._bySubject = new Store(storage, "budgets.bySubject");
  }

  // Execute fn inside an atomic storage transaction. All collections share
  // the same backing database (SqliteStorageBackend), so a transaction on
  // any one collection covers operations across all of them.
  _tx(fn) {
    return this._b._tx(fn);
  }

  createBudget(subjectId, domain, total, hardLimit = null) {
    const budgetId = id("bud");
    const budget = { id: budgetId, subjectId, domain, total, reserved: 0, consumed: 0, createdAt: now(), hardLimit: hardLimit ?? total, suspended: false };
    this._b._insert(budgetId, budget);
    this._addBudgetToSubject(subjectId, budgetId);
    return budget;
  }

  _addBudgetToSubject(subjectId, budgetId) {
    let entry = this._bySubject._get(subjectId);
    if (!entry) { entry = { subjectId, budgetIds: [] }; this._bySubject._insert(subjectId, entry); }
    if (!entry.budgetIds.includes(budgetId)) entry.budgetIds.push(budgetId);
    this._bySubject._set(subjectId, entry);
  }

  reserve(budgetId, amount, txId) {
    return this._tx(() => {
      const b = this._b._get(budgetId);
      if (!b) throw new Error("budget_not_found");
      if (b.suspended) throw new Error("budget_suspended");
      if (!Number.isFinite(amount) || amount <= 0) throw new Error("invalid_amount");
      const headroom = b.hardLimit - b.reserved - b.consumed;
      if (headroom < amount) throw new Error("insufficient_budget");
      const resId = id("res");
      const res = { id: resId, budgetId, amount, status: "reserved", createdAt: now(), txId };
      this._r._insert(resId, res);
      b.reserved += amount;
      this._b._set(budgetId, b);
      return res;
    });
  }

  consume(reservationId) {
    return this._tx(() => {
      const r = this._r._get(reservationId);
      if (!r) throw new Error("reservation_not_found");
      if (r.status !== "reserved") throw new Error("reservation_not_reserved");
      const b = this._b._get(r.budgetId);
      b.reserved -= r.amount;
      b.consumed += r.amount;
      r.status = "consumed";
      this._b._set(r.budgetId, b);
      this._r._set(reservationId, r);
      return { consumed: r.amount, budgetId: r.budgetId };
    });
  }

  release(reservationId) {
    return this._tx(() => {
      const r = this._r._get(reservationId);
      if (!r) throw new Error("reservation_not_found");
      if (r.status !== "reserved") throw new Error("reservation_not_reserved");
      const b = this._b._get(r.budgetId);
      b.reserved -= r.amount;
      r.status = "released";
      this._b._set(r.budgetId, b);
      this._r._set(reservationId, r);
      return { released: r.amount, budgetId: r.budgetId };
    });
  }

  reserveIdempotent(budgetId, amount, txId) {
    return this._tx(() => {
      for (const r of this._r._all()) {
        if (r.txId === txId && r.budgetId === budgetId) {
          // Durable transaction identity: any existing reservation for this
          // txId (reserved, consumed, released, or cancelled) is the
          // authoritative record. Return it without creating a duplicate.
          if (["reserved", "consumed", "released", "cancelled"].includes(r.status)) {
            if (r.amount !== amount) {
              throw new Error("txid_conflicting_amount");
            }
            return r;
          }
        }
      }
      // No existing reservation for this txId — create one.
      const b = this._b._get(budgetId);
      if (!b) throw new Error("budget_not_found");
      if (b.suspended) throw new Error("budget_suspended");
      if (!Number.isFinite(amount) || amount <= 0) throw new Error("invalid_amount");
      const headroom = b.hardLimit - b.reserved - b.consumed;
      if (headroom < amount) throw new Error("insufficient_budget");
      const resId = id("res");
      const res = { id: resId, budgetId, amount, status: "reserved", createdAt: now(), txId };
      this._r._insert(resId, res);
      b.reserved += amount;
      this._b._set(budgetId, b);
      return res;
    });
  }

  suspend(budgetId) {
    const b = this._b._get(budgetId);
    if (!b) return false;
    b.suspended = true;
    this._b._set(budgetId, b);
    return true;
  }

  remaining(budgetId) {
    const b = this._b._get(budgetId);
    if (!b) return null;
    return b.hardLimit - b.reserved - b.consumed;
  }

  listForSubject(subjectId) {
    const entry = this._bySubject._get(subjectId);
    if (!entry) return [];
    return entry.budgetIds.map(id => this._b._get(id)).filter(Boolean);
  }

  budgetsSize() { return this._b._size(); }
  reservationsSize() { return this._r._size(); }

  // Backward-compatible Map views
  get budgets() {
    return this._b._liveMap();
  }
  get reservations() {
    return this._r._liveMap();
  }
  get bySubject() {
    return this._bySubject._liveMap();
  }
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 7. TREASURY DIGITAL TWIN (integer smallest-unit accounting)
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

class TreasuryTwin {
  constructor(storage) {
    this._accts = new Store(storage, "treasury.accounts");
    this._reserves = new Store(storage, "treasury.reserves");
    this._allocs = new Store(storage, "treasury.allocations");
    this._history = new Store(storage, "treasury.history");
    this._totals = new Store(storage, "treasury.totals");
    let totals = this._totals._get("totals");
    if (totals) {
      this.issuance = totals.issuance;
      this.burned = totals.burned;
    } else {
      this.issuance = 0;
      this.burned = 0;
      this._totals._insert("totals", { id: "totals", issuance: 0, burned: 0 });
    }
  }

  totalSupply() { return this.issuance - this.burned; }
  totalSupplyMicro() { return this.totalSupply(); }

  circulating() {
    let sum = 0;
    for (const item of this._accts._all()) {
      sum += typeof item === "number" ? item : (item.value !== undefined ? item.value : 0);
    }
    return sum;
  }
  circulatingMicro() { return this.circulating(); }

  reconcile() {
    let acctSum = 0;
    for (const item of this._accts._all()) {
      acctSum += typeof item === "number" ? item : (item.value !== undefined ? item.value : 0);
    }
    let reserveSum = 0;
    for (const item of this._reserves._all()) {
      reserveSum += typeof item === "number" ? item : (item.value !== undefined ? item.value : 0);
    }
    const expected = this.issuance - this.burned;
    const actual = acctSum + reserveSum;
    return { ok: expected === actual, expected, actual, drift: expected - actual };
  }

  mint(to, amountMicro, ref) {
    if (amountMicro <= 0) throw new Error("invalid_amount");
    const cur = this._accts._get(to);
    const currentVal = typeof cur === "number" ? cur : (cur && cur.value !== undefined ? cur.value : 0);
    this._accts._set(to, currentVal + amountMicro);
    this.issuance += amountMicro;
    this._persistTotals();
    this._record("mint", null, to, amountMicro, ref);
    return { ok: true, balance: this._accts._get(to) };
  }

  burn(from, amountMicro, ref) {
    if (amountMicro <= 0) throw new Error("invalid_amount");
    const cur = this._accts._get(from);
    const bal = typeof cur === "number" ? cur : (cur && cur.value !== undefined ? cur.value : 0);
    if (bal < amountMicro) throw new Error("insufficient_balance");
    this._accts._set(from, bal - amountMicro);
    this.burned += amountMicro;
    this._persistTotals();
    this._record("burn", from, null, amountMicro, ref);
    return { ok: true, balance: this._accts._get(from) };
  }

  transfer(from, to, amountMicro, ref) {
    if (amountMicro <= 0) throw new Error("invalid_amount");
    const curFrom = this._accts._get(from);
    const fromBal = typeof curFrom === "number" ? curFrom : (curFrom && curFrom.value !== undefined ? curFrom.value : 0);
    if (fromBal < amountMicro) throw new Error("insufficient_balance");
    this._accts._set(from, fromBal - amountMicro);
    const curTo = this._accts._get(to);
    const toVal = typeof curTo === "number" ? curTo : (curTo && curTo.value !== undefined ? curTo.value : 0);
    this._accts._set(to, toVal + amountMicro);
    this._record("transfer", from, to, amountMicro, ref);
    return { ok: true };
  }

  allocate(allocations, ref) {
    const totalPercent = allocations.reduce((s, a) => s + a.percent, 0);
    if (totalPercent !== 100) throw new Error("allocation_percent_must_sum_100");
    const supply = this.totalSupply();
    const totalMicro = Math.floor(supply * 1);
    const source = "treasury:issuance";
    const curSource = this._accts._get(source);
    const sourceBal = typeof curSource === "number" ? curSource : (curSource && curSource.value !== undefined ? curSource.value : 0);
    if (sourceBal < totalMicro) throw new Error("insufficient_supply_to_allocate");
    this._accts._set(source, sourceBal - totalMicro);
    const results = [];
    for (const a of allocations) {
      const amountMicro = Math.floor(supply * (a.percent / 100));
      const curRes = this._reserves._get(a.name);
      const resVal = typeof curRes === "number" ? curRes : (curRes && curRes.value !== undefined ? curRes.value : 0);
      this._reserves._set(a.name, resVal + amountMicro);
      results.push({ name: a.name, percent: a.percent, amountMicro, amountAscend: ascend(amountMicro) });
    }
    this._allocs._insert(id("alloc"), { ts: now(), allocations: results, ref });
    return results;
  }

  _persistTotals() {
    this._totals._set("totals", { id: "totals", issuance: this.issuance, burned: this.burned });
  }

  _record(type, from, to, amountMicro, ref) {
    this._history._insert(id("hist"), { ts: now(), type, from, to, amountMicro, ref });
  }

  // Backward-compatible Map views for accounts and reserves
  get accounts() {
    return this._accts._liveMap();
  }
  get reserves() {
    return this._reserves._liveMap();
  }

  snapshot() {
    const reconcile = this.reconcile();
    return {
      issuanceMicro: this.issuance,
      issuanceAscend: ascend(this.issuance),
      burnedMicro: this.burned,
      burnedAscend: ascend(this.burned),
      totalSupplyMicro: this.totalSupply(),
      totalSupplyAscend: ascend(this.totalSupply()),
      circulatingMicro: this.circulating(),
      circulatingAscend: ascend(this.circulating()),
      accountCount: this._accts._size(),
      reserveCount: this._reserves._size(),
      reconcile,
      historyCount: this._history._size(),
    };
  }

  accountsSize() { return this._accts._size(); }
  reservesSize() { return this._reserves._size(); }
  historySize() { return this._history._size(); }
  allocationsSize() { return this._allocs._size(); }

  // Backward-compatible array views (settable for test restore compatibility)
  get allocations() {
    return this._allocationsSnapshot !== undefined ? this._allocationsSnapshot : this._allocs._all();
  }
  set allocations(val) {
    this._allocationsSnapshot = val;
  }
  get history() {
    return this._historySnapshot !== undefined ? this._historySnapshot : this._history._all();
  }
  set history(val) {
    this._historySnapshot = val;
  }
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 8. COMMANDER DELEGATION
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

class DelegationStore {
  constructor(identities, permissions, tokens, treasury, storage) {
    this.identities = identities;
    this.permissions = permissions;
    this.tokens = tokens;
    this.treasury = treasury;
    this._d = new Store(storage, "delegations.delegations");
    this._byPlayer = new Store(storage, "delegations.byPlayer");
  }

  _addDelegationToPlayer(playerId, delegationId) {
    let entry = this._byPlayer._get(playerId);
    if (!entry) { entry = { playerId, delegationIds: [] }; this._byPlayer._insert(playerId, entry); }
    if (!entry.delegationIds.includes(delegationId)) entry.delegationIds.push(delegationId);
    this._byPlayer._set(playerId, entry);
  }

  create({ playerId, commanderId, approvedActions, dailyBudgetMicro, approvedRecipients = [],
           humanConfirmationThresholdMicro = 0, expiresAt = null }) {
    if (!this.identities.isActive(playerId)) throw new Error("player_inactive");
    const delegationId = id("del");
    const del = {
      id: delegationId, playerId, commanderId,
      approvedActions: Array.from(approvedActions),
      dailyBudgetMicro, dailySpentMicro: 0,
      approvedRecipients: Array.from(approvedRecipients),
      humanConfirmationThresholdMicro, expiresAt, createdAt: now(),
      active: true, revoked: false, emergencyStop: false, history: [],
    };
    this._d._insert(delegationId, del);
    this._addDelegationToPlayer(playerId, delegationId);
    return del;
  }

  authorize(playerId, delegationId, action, recipient, amountMicro, requiresHumanConfirm = false) {
    const d = this._d._get(delegationId);
    if (!d || !d.active || d.revoked || d.emergencyStop) throw new Error("delegation_not_active");
    if (d.playerId !== playerId) throw new Error("delegation_not_owned");
    if (d.expiresAt && now() > d.expiresAt) throw new Error("delegation_expired");
    if (!d.approvedActions.includes(action)) throw new Error("action_not_approved");
    if (d.approvedRecipients.length > 0 && !d.approvedRecipients.includes(recipient)) {
      throw new Error("recipient_not_approved");
    }
    if (amountMicro < 0) throw new Error("invalid_amount");
    const remaining = d.dailyBudgetMicro - d.dailySpentMicro;
    if (remaining < amountMicro) throw new Error("daily_budget_exceeded");
    if (d.humanConfirmationThresholdMicro > 0
        && amountMicro >= d.humanConfirmationThresholdMicro
        && !requiresHumanConfirm) {
      throw new Error("human_confirmation_required");
    }
    d.dailySpentMicro += amountMicro;
    d.history.push({ ts: now(), action, recipient, amountMicro, status: "authorized" });
    this._d._set(delegationId, d);
    return { ok: true, delegationId: d.id, dailySpentMicro: d.dailySpentMicro, remaining: remaining - amountMicro };
  }

  revoke(playerId, delegationId) {
    const d = this._d._get(delegationId);
    if (!d || d.playerId !== playerId) return false;
    if (d.revoked) return false;
    d.revoked = true;
    d.active = false;
    this._d._set(delegationId, d);
    return true;
  }

  emergencyStop(playerId, delegationId) {
    const d = this._d._get(delegationId);
    if (!d || d.playerId !== playerId) return false;
    d.emergencyStop = true;
    d.active = false;
    this._d._set(delegationId, d);
    return true;
  }

  listForPlayer(playerId) {
    const entry = this._byPlayer._get(playerId);
    if (!entry) return [];
    return entry.delegationIds.map(id => this._d._get(id)).filter(Boolean);
  }

  delegationsSize() { return this._d._size(); }

  // Backward-compatible Map views
  get delegations() {
    return this._d._liveMap();
  }
  get byPlayer() {
    return this._byPlayer._liveMap();
  }
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 9. TRANSACTION LIFECYCLE
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

class TransactionLedger {
  constructor(treasury, budgets, permissions, identities, storage) {
    this.treasury = treasury;
    this.budgets = budgets;
    this.permissions = permissions;
    this.identities = identities;
    this._tx = new Store(storage, "transactions.txns");
    this._idem = new Store(storage, "transactions.idempotencyKeys");
  }

  create({ idempotencyKey, subjectId, domain, resource, action, amountMicro, audience = [] }) {
    const existing = this._idem._get(idempotencyKey);
    if (existing) {
      return this._tx._get(existing.txId); // durable idempotency
    }
    const txId = id("tx");
    const tx = {
      id: txId, idempotencyKey, subjectId, domain, resource, action, amountMicro,
      audience, status: TX_STATUS.REQUESTED, createdAt: now(),
      validatedAt: null, reservedAt: null, authorizedAt: null, submittedAt: null,
      confirmedAt: null, reconciledAt: null, rejectedAt: null, expiredAt: null,
      rejectionReason: null, reservationId: null,
    };
    this._tx._insert(txId, tx);
    this._idem._insert(idempotencyKey, { idempotencyKey, txId });
    return tx;
  }

  validate(txId) {
    const tx = this._tx._get(txId);
    if (!tx) throw new Error("tx_not_found");
    if (tx.status !== TX_STATUS.REQUESTED) throw new Error("tx_not_requested");
    if (!this.identities.isActive(tx.subjectId)) throw new Error("subject_inactive");
    if (!this.permissions.check(tx.subjectId, tx.domain, tx.resource, tx.action, tx.audience)) {
      this._reject(tx, "permission_denied");
      return { ok: false, status: TX_STATUS.REJECTED, reason: "permission_denied" };
    }
    tx.status = TX_STATUS.VALIDATED;
    tx.validatedAt = now();
    this._tx._set(txId, tx);
    return { ok: true, status: TX_STATUS.VALIDATED };
  }

  reserve(txId, budgetId) {
    const tx = this._tx._get(txId);
    if (!tx) throw new Error("tx_not_found");
    if (tx.status !== TX_STATUS.VALIDATED) throw new Error("tx_not_validated");
    const res = this.budgets.reserveIdempotent(budgetId, tx.amountMicro, tx.id);
    tx.reservationId = res.id;
    tx.status = TX_STATUS.RESERVED;
    tx.reservedAt = now();
    this._tx._set(txId, tx);
    return { ok: true, status: TX_STATUS.RESERVED, reservationId: res.id };
  }

  authorize(txId) {
    const tx = this._tx._get(txId);
    if (!tx) throw new Error("tx_not_found");
    if (tx.status !== TX_STATUS.RESERVED) throw new Error("tx_not_reserved");
    tx.status = TX_STATUS.AUTHORIZED;
    tx.authorizedAt = now();
    this._tx._set(txId, tx);
    return { ok: true, status: TX_STATUS.AUTHORIZED };
  }

  submit(txId) {
    const tx = this._tx._get(txId);
    if (!tx) throw new Error("tx_not_found");
    if (tx.status !== TX_STATUS.AUTHORIZED) throw new Error("tx_not_authorized");
    tx.status = TX_STATUS.SUBMITTED;
    tx.submittedAt = now();
    this._tx._set(txId, tx);
    return { ok: true, status: TX_STATUS.SUBMITTED };
  }

  confirm(txId) {
    const tx = this._tx._get(txId);
    if (!tx) throw new Error("tx_not_found");
    if (tx.status !== TX_STATUS.SUBMITTED) throw new Error("tx_not_submitted");
    if (tx.reservationId) this.budgets.consume(tx.reservationId);
    if (tx.amountMicro > 0) {
      this.treasury.transfer(tx.subjectId, "treasury:house", tx.amountMicro, tx.id);
    }
    tx.status = TX_STATUS.CONFIRMED;
    tx.confirmedAt = now();
    this._tx._set(txId, tx);
    return { ok: true, status: TX_STATUS.CONFIRMED };
  }

  reconcile(txId, outcome) {
    const tx = this._tx._get(txId);
    if (!tx) throw new Error("tx_not_found");
    if (tx.status === TX_STATUS.CONFIRMED || tx.status === TX_STATUS.REJECTED) {
      return { ok: true, status: tx.status, alreadyTerminal: true };
    }
    if (outcome === "confirmed") {
      this.confirm(txId);
    } else if (outcome === "rejected") {
      this._reject(tx, "reconciled_rejected");
      if (tx.reservationId) {
        try { this.budgets.release(tx.reservationId); } catch {}
      }
    } else if (outcome === "manual_review") {
      tx.status = TX_STATUS.MANUAL_REVIEW;
      this._tx._set(txId, tx);
    } else if (outcome === "expired") {
      tx.status = TX_STATUS.EXPIRED;
      tx.expiredAt = now();
      if (tx.reservationId) {
        try { this.budgets.release(tx.reservationId); } catch {}
      }
      this._tx._set(txId, tx);
    } else {
      throw new Error("unknown_outcome");
    }
    tx.reconciledAt = now();
    this._tx._set(txId, tx);
    return { ok: true, status: tx.status };
  }

  retry(txId) {
    const tx = this._tx._get(txId);
    if (!tx) throw new Error("tx_not_found");
    if (tx.status === TX_STATUS.RECONCILED || tx.status === TX_STATUS.CONFIRMED) {
      throw new Error("tx_already_terminal");
    }
    if (tx.status !== TX_STATUS.REJECTED && tx.status !== TX_STATUS.EXPIRED && tx.status !== TX_STATUS.MANUAL_REVIEW) {
      throw new Error("tx_not_retryable");
    }
    const existing = this._idem._get(tx.idempotencyKey);
    if (!existing || existing.txId !== tx.id) throw new Error("idempotency_mismatch");
    tx.status = TX_STATUS.REQUESTED;
    tx.rejectedAt = null; tx.rejectionReason = null; tx.expiredAt = null;
    this._tx._set(txId, tx);
    return { ok: true, status: TX_STATUS.REQUESTED, idempotencyKey: tx.idempotencyKey };
  }

  _reject(tx, reason) {
    tx.status = TX_STATUS.REJECTED;
    tx.rejectedAt = now();
    tx.rejectionReason = reason;
    this._tx._set(tx.id, tx);
  }

  get(txId) { return this._tx._get(txId); }
  list() { return this._tx._all(); }
  txnsSize() { return this._tx._size(); }
  idempotencyKeysSize() { return this._idem._size(); }

  // Backward-compatible Map views
  get txns() {
    return this._tx._liveMap();
  }
  get byIdempotencyKey() {
    return this._idem._liveMap();
  }
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 10. POLICY ENGINE (facade with storage abstraction)
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

class PolicyEngine {
  constructor({ storage = null, storageDir = null } = {}) {
    this._storage = storage || createStorageBackend("memory");
    this._storageDir = storageDir;
    this.identities = new IdentityStore(this._storage);
    this.permissions = new PermissionStore(this._storage);
    this.tokens = new TokenStore(this.identities, this.permissions, this._storage);
    this.budgets = new BudgetStore(this._storage);
    this.treasury = new TreasuryTwin(this._storage);
    this.delegations = new DelegationStore(this.identities, this.permissions, this.tokens, this.treasury, this._storage);
    this.transactions = new TransactionLedger(this.treasury, this.budgets, this.permissions, this.identities, this._storage);
  }

  // Snapshot all state for persistence or inspection.
  snapshot() {
    return {
      identities: {
        agents: Array.from(this.identities.agents.entries()),
        players: Array.from(this.identities.players.entries()),
      },
      permissions: {
        grants: this.permissions._g._all(),
      },
      tokens: {
        tokens: this.tokens._t._all(),
      },
      budgets: {
        budgets: this.budgets._b._all(),
        reservations: this.budgets._r._all(),
      },
      treasury: {
        accounts: Object.fromEntries(this.treasury.accounts.entries()),
        issuance: this.treasury.issuance,
        burned: this.treasury.burned,
        reserves: Object.fromEntries(this.treasury.reserves.entries()),
        allocations: this.treasury._allocs._all(),
        history: this.treasury._history._all(),
      },
      delegations: {
        delegations: this.delegations._d._all().map(d => ({
          ...d,
          approvedActions: Array.isArray(d.approvedActions) ? d.approvedActions : [],
          approvedRecipients: Array.isArray(d.approvedRecipients) ? d.approvedRecipients : [],
          history: d.history || [],
        })),
      },
      transactions: {
        txns: this.transactions._tx._all(),
        idempotencyKeys: this.transactions._idem._all(),
      },
      ts: now(),
    };
  }

  // Restore engine state from a snapshot object.
  restore(snap) {
    this._clear();

    // Identities
    for (const [id, a] of (snap.identities && snap.identities.agents) || []) {
      if (a) this.identities._s._insert(id, a);
    }
    for (const [id, p] of (snap.identities && snap.identities.players) || []) {
      if (p) this.identities._p._insert(id, p);
    }

    // Permissions
    for (const g of (snap.permissions && snap.permissions.grants) || []) {
      if (g) this.permissions._g._insert(g.id, g);
    }
    this._rebuildSubjectIndex(this.permissions, snap.permissions && snap.permissions.grants);

    // Tokens
    for (const t of (snap.tokens && snap.tokens.tokens) || []) {
      if (t) this.tokens._t._insert(t.id, t);
    }
    this._rebuildTokenSubjectIndex(snap.tokens && snap.tokens.tokens);

    // Budgets + reservations
    for (const b of (snap.budgets && snap.budgets.budgets) || []) {
      if (b) this.budgets._b._insert(b.id, b);
    }
    for (const r of (snap.budgets && snap.budgets.reservations) || []) {
      if (r) this.budgets._r._insert(r.id, r);
    }
    this._rebuildBudgetSubjectIndex(snap.budgets && snap.budgets.budgets);

    // Treasury
    if (snap.treasury) {
      this.treasury.issuance = snap.treasury.issuance || 0;
      this.treasury.burned = snap.treasury.burned || 0;
      this.treasury._totals._set("totals", { id: "totals", issuance: this.treasury.issuance, burned: this.treasury.burned });
      for (const [acctId, bal] of Object.entries(snap.treasury.accounts || {})) {
        this.treasury._accts._insert(acctId, typeof bal === "number" ? bal : (bal && bal.value !== undefined ? bal.value : bal));
      }
      for (const [resId, amt] of Object.entries(snap.treasury.reserves || {})) {
        this.treasury._reserves._insert(resId, typeof amt === "number" ? amt : (amt && amt.value !== undefined ? amt.value : amt));
      }
      for (const a of (snap.treasury.allocations) || []) {
        if (a) this.treasury._allocs._insert(a.id || id("alloc"), a);
      }
      for (const h of (snap.treasury.history) || []) {
        if (h) this.treasury._history._insert(h.id || id("hist"), h);
      }
    }

    // Delegations
    for (const d of (snap.delegations && snap.delegations.delegations) || []) {
      if (d) {
        this.delegations._d._insert(d.id, {
          ...d,
          approvedActions: Array.isArray(d.approvedActions) ? d.approvedActions : [],
          approvedRecipients: Array.isArray(d.approvedRecipients) ? d.approvedRecipients : [],
          history: d.history || [],
        });
      }
    }
    this._rebuildDelegationByPlayer(snap.delegations && snap.delegations.delegations);

    // Transactions
    for (const t of (snap.transactions && snap.transactions.txns) || []) {
      if (t) this.transactions._tx._insert(t.id, t);
    }
    for (const k of (snap.transactions && snap.transactions.idempotencyKeys) || []) {
      if (k) this.transactions._idem._insert(k.idempotencyKey, k);
    }
  }

  _clear() {
    this.identities._s._map?.clear();
    this.identities._p._map?.clear();
    this.identities._rev._map?.clear();
    this.permissions._g._map?.clear();
    this.permissions._bySubject._map?.clear();
    this.tokens._t._map?.clear();
    this.tokens._bySubject._map?.clear();
    this.budgets._b._map?.clear();
    this.budgets._r._map?.clear();
    this.budgets._bySubject._map?.clear();
    this.treasury._accts._map?.clear();
    this.treasury._reserves._map?.clear();
    this.treasury._allocs._map?.clear();
    this.treasury._history._map?.clear();
    this.treasury._totals._map?.clear();
    this.delegations._d._map?.clear();
    this.delegations._byPlayer._map?.clear();
    this.transactions._tx._map?.clear();
    this.transactions._idem._map?.clear();
    this.treasury.issuance = 0;
    this.treasury.burned = 0;
  }

  _rebuildSubjectIndex(store, items) {
    const indexStore = store._bySubject;
    const grants = items || [];
    const bySubject = {};
    for (const item of grants) {
      if (!item) continue;
      const subj = item.subjectId;
      if (!bySubject[subj]) bySubject[subj] = [];
      bySubject[subj].push(item.id);
    }
    for (const [subj, ids] of Object.entries(bySubject)) {
      indexStore._insert(subj, { subjectId: subj, grantIds: ids });
    }
  }

  _rebuildTokenSubjectIndex(tokens) {
    const indexStore = this.tokens._bySubject;
    const bySubject = {};
    for (const item of tokens) {
      if (!item) continue;
      const subj = item.subjectId;
      if (!bySubject[subj]) bySubject[subj] = [];
      bySubject[subj].push(item.id);
    }
    for (const [subj, ids] of Object.entries(bySubject)) {
      indexStore._insert(subj, { subjectId: subj, tokenIds: ids });
    }
  }

  _rebuildBudgetSubjectIndex(budgets) {
    const bySubject = {};
    for (const b of budgets) {
      if (!b) continue;
      if (!bySubject[b.subjectId]) bySubject[b.subjectId] = [];
      bySubject[b.subjectId].push(b.id);
    }
    for (const [subj, ids] of Object.entries(bySubject)) {
      this.budgets._bySubject._insert(subj, { subjectId: subj, budgetIds: ids });
    }
  }

  _rebuildDelegationByPlayer(delegations) {
    const byPlayer = {};
    for (const d of delegations) {
      if (!d) continue;
      if (!byPlayer[d.playerId]) byPlayer[d.playerId] = [];
      byPlayer[d.playerId].push(d.id);
    }
    for (const [player, ids] of Object.entries(byPlayer)) {
      this.delegations._byPlayer._insert(player, { playerId: player, delegationIds: ids });
    }
  }

  // Persist all dirty collections to disk (FileStorageBackend only).
  persist() {
    if (this._storage.persist) this._storage.persist();
  }

  // Persist a single collection immediately (FileStorageBackend only).
  persistCollection(name) {
    if (this._storage.persistCollection) this._storage.persistCollection(name);
  }

  status() {
    return {
      domains: [DOMAIN.AUTH, DOMAIN.AI, DOMAIN.ECONOMY],
      identities: { agents: this.identities.agentsSize(), players: this.identities.playersSize() },
      permissions: { grants: this.permissions.grantsSize() },
      tokens: { sessions: this.tokens.tokensSize() },
      budgets: { count: this.budgets.budgetsSize() },
      treasury: this.treasury.snapshot(),
      delegations: { count: this.delegations.delegationsSize() },
      transactions: { count: this.transactions.txnsSize() },
      reconcileOk: this.treasury.reconcile().ok,
      storage: this._storage.constructor.name,
    };
  }
}

module.exports = {
  DOMAIN, TOKEN_KIND, TX_STATUS, MICRO_PER_ASCEND, micro, ascend, now, id,
  IdentityStore, PermissionStore, TokenStore, BudgetStore, TreasuryTwin,
  DelegationStore, TransactionLedger, PolicyEngine,
  Store,
  MemoryStorageBackend, FileStorageBackend, createStorageBackend,
};
