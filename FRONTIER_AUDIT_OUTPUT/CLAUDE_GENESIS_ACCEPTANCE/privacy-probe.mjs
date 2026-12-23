// Black-box Genesis privacy probe (Claude, independent). Read-only: GET requests and one WebSocket per viewer.
// Run against a LOCAL server backed by a disposable database, after the owner has begun Genesis.
//
//   node privacy-probe.mjs --base http://localhost:5000 \
//     --owner-id <playerId> --owner-token <token> --rival-id <playerId> --rival-token <token> \
//     [--commander-id <id>] [--seed-hex <64 hex chars, read from the disposable DB>]
//
// Fails (exit 1) when any response body or socket frame:
//   - has a key containing "seed" (any case), for any viewer;
//   - contains the seed value as hex, base64 or base64url (when --seed-hex is given);
//   - (rival viewer only) has a DNA/genesis-profile key on an object with the owner's Commander id.
// Tokens are never printed.
const args = Object.fromEntries(process.argv.slice(2).reduce((a, v, i, all) => (v.startsWith("--") ? [...a, [v.slice(2), all[i + 1]]] : a), []));
const base = (args.base || "http://localhost:5000").replace(/\/$/, "");
for (const k of ["owner-id", "owner-token", "rival-id", "rival-token"]) if (!args[k]) { console.error(`missing --${k}`); process.exit(2); }

const seedForms = [];
if (args["seed-hex"]) {
  const buf = Buffer.from(args["seed-hex"], "hex");
  if (buf.length !== 32) { console.error("--seed-hex must be 32 bytes"); process.exit(2); }
  seedForms.push(buf.toString("hex"), buf.toString("hex").toUpperCase(), buf.toString("base64"), buf.toString("base64url"));
}
const SEED_KEY = /seed/i;
const DNA_KEY = /^(dna|genesis|genesisDna|genesisProfile|traits|dnaTraits|archetype|doctrine)$/i;

function paths(ownerId, commanderId) {
  const p = [
    "/api/game/state", "/api/game/state?format=sync", "/api/game/slim-state",
    `/api/game/player/${ownerId}`, "/api/game/leaderboard", "/api/commanders/leaderboard", "/api/trade/leaderboard",
    `/api/players/${ownerId}/commander-stats`, `/api/players/${ownerId}/battle-stats`,
    `/api/commander/${ownerId}`,
    "/api/intelligence/commander-briefing", "/api/intelligence/commander-answer?question=vulnerable",
    "/api/dev/tools/state", "/api/dev/tools/nfts", "/api/dev/tools/transactions",
  ];
  if (commanderId) p.push(`/nft/metadata/commander/${commanderId}`, `/api/nft/commander/${commanderId}`);
  return p;
}

function scan(value, where, viewer, ownerCommanderId, findings, path = "$") {
  if (value === null || typeof value !== "object") {
    if (typeof value === "string") for (const f of seedForms) if (value.includes(f)) findings.push(`${viewer} ${where} ${path}: seed value present`);
    return;
  }
  const isOwnersCommander = ownerCommanderId && (value.id === ownerCommanderId || value.commanderId === ownerCommanderId);
  for (const [k, v] of Object.entries(value)) {
    if (SEED_KEY.test(k)) findings.push(`${viewer} ${where} ${path}.${k}: seed key`);
    if (viewer === "rival" && isOwnersCommander && DNA_KEY.test(k) && v != null) findings.push(`rival ${where} ${path}.${k}: owner DNA visible to rival`);
    scan(v, where, viewer, ownerCommanderId, findings, `${path}.${k}`);
  }
}

function scanText(text, where, viewer, ownerCommanderId, findings) {
  for (const f of seedForms) if (text.includes(f)) findings.push(`${viewer} ${where}: seed value present (raw body)`);
  try { scan(JSON.parse(text), where, viewer, ownerCommanderId, findings); } catch { /* non-JSON body: raw check above only */ }
}

async function socketFrames(token, ms = 4000) {
  if (typeof WebSocket === "undefined") return { skipped: "no WebSocket in this Node" };
  const url = base.replace(/^http/, "ws") + "/ws?token=" + encodeURIComponent(token);
  return new Promise((resolve) => {
    const frames = []; let ws;
    try { ws = new WebSocket(url); } catch (e) { resolve({ error: String(e.message) }); return; }
    ws.onmessage = (e) => frames.push(typeof e.data === "string" ? e.data : "[binary]");
    ws.onerror = () => {};
    setTimeout(() => { try { ws.close(); } catch {} resolve({ frames }); }, ms);
  });
}

const findings = []; const report = [];
const commanderId = args["commander-id"] || null;
for (const [viewer, token] of [["owner", args["owner-token"]], ["rival", args["rival-token"]]]) {
  for (const p of paths(args["owner-id"], commanderId)) {
    try {
      const r = await fetch(base + p, { headers: { Authorization: `Bearer ${token}` } });
      const text = await r.text();
      report.push(`${viewer} ${r.status} ${p} (${text.length} B)`);
      if (r.ok) scanText(text, p, viewer, commanderId, findings);
    } catch (e) { report.push(`${viewer} ERR ${p}: ${String(e.message).slice(0, 80)}`); }
  }
  const ws = await socketFrames(token);
  report.push(`${viewer} ws: ${ws.frames ? ws.frames.length + " frames" : ws.skipped || ws.error}`);
  for (const [i, f] of (ws.frames || []).entries()) scanText(f, `ws#${i}`, viewer, commanderId, findings);
}
console.log(report.join("\n"));
console.log(seedForms.length ? "seed value check: on" : "seed value check: OFF (pass --seed-hex from the disposable DB to enable)");
if (findings.length) { console.log("PRIVACY_FAIL\n" + [...new Set(findings)].slice(0, 50).join("\n")); process.exit(1); }
console.log("PRIVACY_PASS");
