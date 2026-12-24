// delta-sync.js — FRONTIER DATABASE_PERFORMANCE_LAB (Finding 3)
// REAL DELTA SYNCHRONIZATION: monotonic change revisions independent of plot ID.
// Tests updates to old parcels, deletions, multiple changes, reconnection,
// missed events, and full resynchronization.
// Usage: node delta-sync.js

const fs = require("fs");

const TOTAL_PARCELS = 21000;

// Monotonic revision counter (independent of plot ID)
class DeltaSync {
  constructor() {
    this.state = new Map();      // plotId -> { ownerId, biome, ... }
    this.revision = 0;
    this.events = [];            // { rev, plotId, op ('upsert'|'delete'), payload }
  }
  upsert(plotId, payload) {
    const prev = this.state.get(plotId);
    const changed = !prev || JSON.stringify(prev) !== JSON.stringify(payload);
    if (changed) {
      this.state.set(plotId, payload);
      this.revision++;
      this.events.push({ rev: this.revision, plotId, op: "upsert", payload });
    }
    return this.revision;
  }
  delete(plotId) {
    if (this.state.has(plotId)) {
      this.state.delete(plotId);
      this.revision++;
      this.events.push({ rev: this.revision, plotId, op: "delete", payload: null });
    }
    return this.revision;
  }
  // Client sync: return all events after 'since' revision
  sync(since) {
    return {
      rev: this.revision,
      events: this.events.filter(e => e.rev > since),
    };
  }
  // Full resync when client missed too many events or reconnects
  fullSync() {
    return { rev: this.revision, events: [...this.events], state: [...this.state.entries()] };
  }
}

function run() {
  const sync = new DeltaSync();

  // Seed initial state
  for (let i = 0; i < TOTAL_PARCELS; i++) sync.upsert(i, { ownerId: `u${i % 1000}`, biome: "forest" });

  const initialRev = sync.revision;
  console.log(`Initial revision: ${initialRev} (${TOTAL_PARCELS} parcels)`);

  // Test A: updates to old parcels (not just newest)
  const oldPlot = 5;
  sync.upsert(oldPlot, { ownerId: "u_new", biome: "desert" });
  const revAfterUpdate = sync.revision;

  // Test B: deletions
  sync.delete(100);
  const revAfterDelete = sync.revision;

  // Test C: multiple changes
  for (let i = 0; i < 50; i++) sync.upsert(i, { ownerId: `u_batch`, biome: "mountain" });
  const revAfterBatch = sync.revision;

  // Test D: client sync from various 'since' revisions
  const syncFrom0 = sync.sync(0).events.length;
  const syncFromBatch = sync.sync(revAfterBatch).events.length;
  const syncFromLatest = sync.sync(sync.revision).events.length;

  // Test E: missed events / reconnect -> client provides stale 'since', gets delta
  const staleSince = initialRev + 10;
  const deltaOnReconnect = sync.sync(staleSince).events.length;

  // Test F: full resync (missed too many events)
  const full = sync.fullSync();
  const fullStateCount = full.state.length; // should be TOTAL_PARCELS - 1 (plot 100 deleted)

  // Monotonicity check: revision must strictly increase on change
  let monotonic = true;
  let lastRev = 0;
  sync.events.forEach(e => { if (e.rev <= lastRev) monotonic = false; lastRev = e.rev; });

  // Verification: sync(0) should include all changes
  let allEventsCaptured = sync.sync(0).events.length === sync.events.length;

  console.log("");console.log("=== DELTA SYNC TESTS ===");
  console.log(`initialRev=${initialRev}`);
  console.log(`revAfterUpdate(old parcel)=${revAfterUpdate} (expected ${initialRev+1}): ${revAfterUpdate === initialRev + 1 ? "PASS" : "FAIL"}`);
  console.log(`revAfterDelete= ${revAfterDelete} (expected ${initialRev+2}): ${revAfterDelete === initialRev + 2 ? "PASS" : "FAIL"}`);
  console.log(`revAfterBatch= ${revAfterBatch} (expected ${initialRev+2+50}): ${revAfterBatch === initialRev + 2 + 50 ? "PASS" : "FAIL"}`);
  console.log(`syncFrom0 events=${syncFrom0} (total events=${sync.events.length}): ${allEventsCaptured ? "PASS" : "FAIL"}`);
  console.log(`syncFromBatch events=${syncFromBatch} (expected 0 after latest): ${syncFromBatch === 0 ? "PASS" : "FAIL"}`);
  console.log(`syncFromLatest events=${syncFromLatest} (expected 0): ${syncFromLatest === 0 ? "PASS" : "FAIL"}`);
  console.log(`deltaOnReconnect (staleSince=${staleSince}) events=${deltaOnReconnect}`);
  console.log(`fullResync stateCount=${fullStateCount} (expected ${TOTAL_PARCELS - 1}): ${fullStateCount === TOTAL_PARCELS - 1 ? "PASS" : "FAIL"}`);
  console.log(`monotonic revisions: ${monotonic ? "PASS" : "FAIL"}`);

  const allPass = (revAfterUpdate === initialRev + 1) && (revAfterDelete === initialRev + 2) &&
    (revAfterBatch === initialRev + 2 + 50) && allEventsCaptured &&
    (syncFromBatch === 0) && (syncFromLatest === 0) && (fullStateCount === TOTAL_PARCELS - 1) && monotonic;

  fs.writeFileSync("delta-sync-results.csv",
    "test,result,expected\n" +
    `update_old_parcel,${revAfterUpdate},${initialRev + 1}\n` +
    `delete,${revAfterDelete},${initialRev + 2}\n` +
    `batch_50,${revAfterBatch},${initialRev + 2 + 50}\n` +
    `sync_from_0,${syncFrom0},${sync.events.length}\n` +
    `sync_from_batch,${syncFromBatch},0\n` +
    `sync_from_latest,${syncFromLatest},0\n` +
    `delta_on_reconnect,${deltaOnReconnect},-\n` +
    `full_resync_state_count,${fullStateCount},${TOTAL_PARCELS - 1}\n` +
    `monotonic_revisions,${monotonic ? 1 : 0},1\n` +
    `all_pass,${allPass ? 1 : 0},1\n`);
  console.log(`\nAll delta sync tests PASS: ${allPass ? "YES" : "NO"}`);
  process.exit(allPass ? 0 : 1);
}

run();
