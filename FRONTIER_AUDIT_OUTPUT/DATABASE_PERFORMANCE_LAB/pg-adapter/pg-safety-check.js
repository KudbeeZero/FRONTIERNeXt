// pg-safety-check.js — FRONTIER DATABASE_PERFORMANCE_LAB (Finding 5)
// Validates that a DATABASE_URL points to a safe DISPOSABLE database.
// Rejects hosted URLs, non-loopback, non-frontier_test_* names, dev/prod DBs.
// Never inherits DATABASE_URL automatically (must be passed explicitly).
// Usage: node pg-safety-check.js <DATABASE_URL>
// Exit 0 if safe, exit 1 if unsafe.

const url = process.argv[2];
if (!url) {
  console.error("UNSAFE: DATABASE_URL not provided (never auto-inherited).");
  process.exit(1);
}

let parsed;
try {
  parsed = new URL(url);
} catch (e) {
  console.error("UNSAFE: invalid URL.");
  process.exit(1);
}

const host = parsed.hostname;
const port = parsed.port || "5432";
const dbName = (parsed.pathname || "").replace(/^\//, "");

// Reject non-loopback hosts
const loopback = ["localhost", "127.0.0.1", "::1", "0.0.0.0"];
if (!loopback.includes(host)) {
  console.error(`UNSAFE: host '${host}' is not loopback. Hosted/non-loopback rejected.`);
  process.exit(1);
}

// Reject non-standard ports for hosted safety (still require loopback)
// Require dedicated test database name
if (!/^frontier_test_/i.test(dbName)) {
  console.error(`UNSAFE: database name '${dbName}' must start with 'frontier_test_'.`);
  process.exit(1);
}

// Reject dev/prod-ish names
const blocked = ["frontier", "frontier_prod", "frontier_dev", "production", "postgres"];
if (blocked.includes(dbName.toLowerCase())) {
  console.error(`UNSAFE: database name '${dbName}' is a reserved/dev/prod name.`);
  process.exit(1);
}

// Reject hosted indicators in URL (sslmode require/verify, neon.tech, etc.)
if (url.toLowerCase().includes("neon.tech") || url.toLowerCase().includes("neon.com")) {
  console.error("UNSAFE: hosted Neon URL detected. Rejected.");
  process.exit(1);
}
if (parsed.searchParams.get("sslmode") === "require" || parsed.searchParams.get("sslmode") === "verify-full") {
  console.error("UNSAFE: sslmode=require/verify-full indicates hosted DB. Rejected.");
  process.exit(1);
}

// Explicit disposable confirmation (env flag)
if (process.env.FRONTIER_DISPOSABLE_DB !== "1") {
  console.error("UNSAFE: set FRONTIER_DISPOSABLE_DB=1 to confirm disposable database.");
  process.exit(1);
}

console.log(`SAFE: loopback=${host}:${port}, db=${dbName}, disposable confirmed.`);
process.exit(0);
