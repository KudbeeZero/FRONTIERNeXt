// FRONTIER Secure Token Harness — Storage Abstraction
//
// Defines a storage backend interface so the policy engine can be backed by
// either in-memory Maps (prototype), disposable local JSON files, or an
// embedded SQLite transactional database.
//
// All backends implement the same interface. No backend touches Frontier's
// application database.
//
// Constraints:
//   - No external dependencies (Node built-ins only)
//   - Disposable local storage exclusively
//   - No hosted databases, no production DB access

"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const { DatabaseSync } = require("node:sqlite");
const crypto = require("crypto");

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 1. STORAGE BACKEND INTERFACE
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

// A storage backend provides CRUD over named collections plus
// snapshot/restore for persistence across process restarts.
class StorageBackend {
  constructor() {
    if (this.constructor === StorageBackend) {
      throw new Error("StorageBackend is abstract");
    }
  }

  // Collection operations
  collection(name) { throw new Error("not implemented"); }
  snapshot() { throw new Error("not implemented"); }
  restore(snap) { throw new Error("not implemented"); }
  close() { throw new Error("not implemented"); }
}

// A simple in-memory collection backed by a Map, with optional indexing.
class MemoryCollection {
  constructor() {
    this._items = new Map(); // id -> object
    this._indexes = new Map(); // indexName -> Map(value -> Set<id>)
  }

  insert(id, item) {
    this._items.set(id, item);
    this._reindex(id, item, null);
    return item;
  }

  get(id) {
    return this._items.get(id);
  }

  set(id, item) {
    const old = this._items.get(id);
    this._items.set(id, item);
    this._reindex(id, item, old);
    return item;
  }

  delete(id) {
    const old = this._items.get(id);
    if (!old) return false;
    this._reindex(id, null, old);
    this._items.delete(id);
    return true;
  }

  find(predicate) {
    const out = [];
    for (const item of this._items.values()) {
      if (predicate(item)) out.push(item);
    }
    return out;
  }

  findByIndex(indexName, value) {
    const idx = this._indexes.get(indexName);
    if (!idx) return [];
    const ids = idx.get(value);
    if (!ids) return [];
    return Array.from(ids).map(id => this._items.get(id)).filter(Boolean);
  }

  all() {
    return Array.from(this._items.values());
  }

  entries() {
    return Array.from(this._items.entries());
  }

  size() {
    return this._items.size;
  }

  _reindex(id, newItem, oldItem) {
    if (oldItem) {
      for (const [indexName, indexValue] of Object.entries(oldItem)) {
        if (indexValue === undefined || indexValue === null) continue;
        const idx = this._indexes.get(indexName);
        if (idx) {
          const ids = idx.get(indexValue);
          if (ids) ids.delete(id);
        }
      }
    }
    if (newItem) {
      for (const [indexName, indexValue] of Object.entries(newItem)) {
        if (indexValue === undefined || indexValue === null) continue;
        if (!this._indexes.has(indexName)) this._indexes.set(indexName, new Map());
        const idx = this._indexes.get(indexName);
        if (!idx.has(indexValue)) idx.set(indexValue, new Set());
        idx.get(indexValue).add(id);
      }
    }
  }

  ensureIndex(indexName) {
    if (!this._indexes.has(indexName)) {
      this._indexes.set(indexName, new Map());
      for (const [id, item] of this._items) {
        const value = item[indexName];
        if (value !== undefined && value !== null) {
          if (!this._indexes.get(indexName).has(value)) {
            this._indexes.get(indexName).set(value, new Set());
          }
          this._indexes.get(indexName).get(value).add(id);
        }
      }
    }
  }
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 2. IN-MEMORY STORAGE BACKEND (prototype, no persistence)
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

class MemoryStorageBackend extends StorageBackend {
  constructor() {
    super();
    this._collections = new Map();
  }

  collection(name) {
    let col = this._collections.get(name);
    if (!col) {
      col = new MemoryCollection();
      this._collections.set(name, col);
    }
    return col;
  }

  snapshot() {
    const data = {};
    for (const [name, col] of this._collections) {
      data[name] = col.all();
    }
    return data;
  }

  restore(snap) {
    this._collections = new Map();
    for (const [name, items] of Object.entries(snap)) {
      const col = new MemoryCollection();
      for (const item of items) {
        if (item && item.id) col.insert(item.id, item);
      }
      this._collections.set(name, col);
    }
  }

  close() {
    // No-op for in-memory
  }
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 3. FILE STORAGE BACKEND (disposable local JSON files)
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

// Writes one JSON file per collection in an isolated directory.
// Survives process restore: snapshot() writes, restore() reads.
// Directory is disposable (OS temp dir by default) and cleaned up on close().
class FileStorageBackend extends StorageBackend {
  constructor(dir = null) {
    super();
    this._dir = dir || fs.mkdtempSync(path.join(os.tmpdir(), "frontier-harness-"));
    this._collections = new Map(); // name -> { _items: Map, dirty: boolean }
    this._loaded = false;
    fs.mkdirSync(this._dir, { recursive: true });
  }

  _path(name) {
    return path.join(this._dir, `${name}.json`);
  }

  _ensureLoaded() {
    if (this._loaded) return;
    this._loaded = true;
    // Load existing files on first access
    try {
      const entries = fs.readdirSync(this._dir);
      for (const entry of entries) {
        if (!entry.endsWith(".json")) continue;
        const name = entry.slice(0, -5);
        const full = this._path(name);
        const raw = fs.readFileSync(full, "utf8");
        const items = JSON.parse(raw);
        const col = { _items: new Map(), dirty: false };
        for (const item of items) {
          if (item && item.id) col._items.set(item.id, item);
        }
        this._collections.set(name, col);
      }
    } catch (e) {
      // First run, no files yet — start empty
    }
  }

  collection(name) {
    this._ensureLoaded();
    let col = this._collections.get(name);
    if (!col) {
      col = { _items: new Map(), dirty: false };
      this._collections.set(name, col);
    }
    return {
      insert: (id, item) => {
        col._items.set(id, item);
        col.dirty = true;
        return item;
      },
      get: (id) => col._items.get(id),
      set: (id, item) => {
        col._items.set(id, item);
        col.dirty = true;
        return item;
      },
      delete: (id) => {
        const had = col._items.has(id);
        col._items.delete(id);
        if (had) col.dirty = true;
        return had;
      },
      find: (predicate) => {
        const out = [];
        for (const item of col._items.values()) {
          if (predicate(item)) out.push(item);
        }
        return out;
      },
      findByIndex: (indexName, value) => {
        // File backend does not maintain secondary indexes; scan instead.
        return col._findByIndex ? col._findByIndex(indexName, value) : col.find(i => i[indexName] === value);
      },
      all: () => Array.from(col._items.values()),
      entries: () => Array.from(col._items.entries()),
      size: () => col._items.size,
      markDirty: () => { col.dirty = true; },
    };
  }

  snapshot() {
    this._ensureLoaded();
    const data = {};
    for (const [name, col] of this._collections) {
      data[name] = col.all();
    }
    return data;
  }

  // Persist all dirty collections to disk. Call before process exit.
  persist() {
    this._ensureLoaded();
    for (const [name, col] of this._collections) {
      if (!col.dirty) continue;
      const items = Array.from(col._items.values());
      fs.writeFileSync(this._path(name), JSON.stringify(items, null, 2));
      col.dirty = false;
    }
  }

  // Persist a single collection immediately (for crash safety on critical writes).
  persistCollection(name) {
    this._ensureLoaded();
    const col = this._collections.get(name);
    if (!col) return;
    fs.writeFileSync(this._path(name), JSON.stringify(col.all(), null, 2));
    col.dirty = false;
  }

  restore(snap) {
    this._collections = new Map();
    for (const [name, items] of Object.entries(snap)) {
      const col = { _items: new Map(), dirty: true };
      for (const item of items) {
        if (item && item.id) col._items.set(item.id, item);
      }
      this._collections.set(name, col);
    }
    this.persist();
  }

  close() {
    try { this.persist(); } catch {}
    // Clean up disposable directory
    try {
      const entries = fs.readdirSync(this._dir);
      for (const entry of entries) {
        try { fs.unlinkSync(path.join(this._dir, entry)); } catch {}
      }
      fs.rmdirSync(this._dir);
    } catch {}
  }
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 4. SQLITE STORAGE BACKEND (embedded transactional database)
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
//
// Contrast with FileStorageBackend (snapshot persistence):
//   - Snapshot persistence writes the entire state at once, on demand.
//     A crash between snapshots loses all intermediate changes.
//   - SQLite durability uses real SQL transactions (BEGIN IMMEDIATE / COMMIT /
//     ROLLBACK) with WAL mode. Each committed operation is durably stored.
//     Crash recovery is handled by SQLite's journal/WAL replay.
//
// Contrast with the previous custom WAL implementation:
//   - Custom WAL was file-append based with manual fsync, no SQL constraints,
//     no ACID guarantees beyond best-effort, and no concurrency control.
//   - SQLite provides a real embedded transactional database with proper
//     locking, constraints, and crash recovery.
//
// All backends are isolated to a disposable local database file — never
// Frontier's application database.

function sqlString(value) {
  return JSON.stringify(value);
}

function parseSqlData(raw) {
  try { return JSON.parse(raw); } catch { return undefined; }
}

class SqliteStorageBackend extends StorageBackend {
  constructor(dir = null) {
    super();
    this._dir = dir || fs.mkdtempSync(path.join(os.tmpdir(), "frontier-sql-"));
    fs.mkdirSync(this._dir, { recursive: true });
    this._dbPath = path.join(this._dir, "state.db");
    this._db = new DatabaseSync(this._dbPath);
    this._db.exec("PRAGMA journal_mode = WAL");
    this._db.exec("PRAGMA synchronous = FULL");
    this._db.exec("PRAGMA busy_timeout = 10000");
    this._collections = new Map(); // name -> true (created)
    this._ensureSchema();
  }

  _ensureSchema() {
    this._db.exec(`
      CREATE TABLE IF NOT EXISTS collections (
        name TEXT PRIMARY KEY
      );
    `);
  }

  _tableName(name) {
    // Sanitize collection name for use as a SQL identifier
    return "col_" + String(name).replace(/[^a-zA-Z0-9_]/g, "_");
  }

  _ensureCollection(name) {
    if (this._collections.has(name)) return;
    const t = this._tableName(name);
    this._db.exec(`
      CREATE TABLE IF NOT EXISTS ${t} (
        id TEXT PRIMARY KEY,
        data TEXT NOT NULL
      );
    `);
    this._db.exec(
      "INSERT OR IGNORE INTO collections(name) VALUES (?)",
      [name],
    );
    this._collections.set(name, true);
  }

  collection(name) {
    this._ensureCollection(name);
    const t = this._tableName(name);
    const db = this._db;
    const upsertStmt = db.prepare(`INSERT OR REPLACE INTO ${t} (id, data) VALUES (?, ?)`);
    const getStmt = db.prepare(`SELECT data FROM ${t} WHERE id = ?`);
    const deleteStmt = db.prepare(`DELETE FROM ${t} WHERE id = ?`);
    const allStmt = db.prepare(`SELECT id, data FROM ${t}`);

    return {
      insert: (id, item) => {
        upsertStmt.run(id, sqlString(item));
        return item;
      },
      get: (id) => {
        const row = getStmt.get(id);
        return row ? parseSqlData(row.data) : undefined;
      },
      set: (id, item) => {
        upsertStmt.run(id, sqlString(item));
        return item;
      },
      delete: (id) => {
        const info = deleteStmt.run(id);
        return info.changes > 0;
      },
      find: (predicate) => {
        const rows = allStmt.all();
        const out = [];
        for (const row of rows) {
          const item = parseSqlData(row.data);
          if (item && predicate(item)) out.push(item);
        }
        return out;
      },
      findByIndex: (indexName, value) => {
        return this.collection(name).find(i => i[indexName] === value);
      },
      all: () => {
        const rows = allStmt.all();
        return rows.map(row => parseSqlData(row.data)).filter(Boolean);
      },
      entries: () => {
        const rows = allStmt.all();
        return rows.map(row => [row.id, parseSqlData(row.data)]).filter(([, v]) => v !== undefined);
      },
      size: () => {
        const row = db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get();
        return row.n;
      },
      beginTransaction: () => {
        db.exec("BEGIN IMMEDIATE");
        return {
          commit: () => { db.exec("COMMIT"); },
          rollback: () => { db.exec("ROLLBACK"); },
        };
      },
    };
  }

  snapshot() {
    const data = {};
    for (const name of this._collections.keys()) {
      data[name] = this.collection(name).all();
    }
    return data;
  }

  restore(snap) {
    for (const [name, items] of Object.entries(snap)) {
      this._ensureCollection(name);
      const col = this._tableName(name);
      const tx = this._db;
      const insert = tx.prepare(`INSERT OR REPLACE INTO ${col} (id, data) VALUES (?, ?)`);
      tx.exec("BEGIN IMMEDIATE");
      for (const item of items) {
        if (item && item.id !== undefined) {
          insert.run(item.id, sqlString(item));
        }
      }
      tx.exec("COMMIT");
    }
  }

  close(keepFile = false) {
    try { this._db.close(); } catch {}
    if (keepFile) return;
    // Delete the disposable database file
    try {
      if (fs.existsSync(this._dbPath)) fs.unlinkSync(this._dbPath);
      // Also remove WAL/SHM sidecar files
      for (const suffix of ["-wal", "-shm"]) {
        try { fs.unlinkSync(this._dbPath + suffix); } catch {}
      }
      fs.rmdirSync(this._dir);
    } catch {}
  }
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 5. FACTORY
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

function createStorageBackend(type = "memory", dir = null) {
  if (type === "file") return new FileStorageBackend(dir);
  if (type === "sqlite") return new SqliteStorageBackend(dir);
  if (type === "transactional") {
    // Backward-compatible alias: transactional now maps to SQLite
    return new SqliteStorageBackend(dir);
  }
  return new MemoryStorageBackend();
}

module.exports = {
  StorageBackend,
  MemoryStorageBackend,
  FileStorageBackend,
  MemoryCollection,
  SqliteStorageBackend,
  createStorageBackend,
};
