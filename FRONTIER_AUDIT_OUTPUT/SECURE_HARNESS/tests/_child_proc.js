// Child process for transactional storage test 3 (independent process crash recovery).
// Mode "write": writes two treasury accounts to a SqliteStorageBackend and exits.
// Mode "read": reopens the same backend and prints balances as JSON.

"use strict";

const path = require("path");
const { SqliteStorageBackend } = require("../engine/storage");

const dir = process.env.FRONTIER_TEST_DIR;
const mode = process.env.FRONTIER_TEST_MODE;

if (!dir || !mode) {
  console.error("Missing FRONTIER_TEST_DIR or FRONTIER_TEST_MODE");
  process.exit(1);
}

const backend = new SqliteStorageBackend(dir);
const accts = backend.collection("treasury.accounts");

if (mode === "write") {
  accts.insert("acct-1", { id: "acct-1", value: 5000 });
  accts.insert("acct-2", { id: "acct-2", value: 3000 });
  backend.close(true);
} else if (mode === "read") {
  const a1 = accts.get("acct-1");
  const a2 = accts.get("acct-2");
  console.log(JSON.stringify({ a1: a1 ? a1.value : null, a2: a2 ? a2.value : null }));
  backend.close();
} else {
  console.error("Unknown mode: " + mode);
  process.exit(1);
}
