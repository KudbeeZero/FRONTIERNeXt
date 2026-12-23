const { spawn } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const serverPath = path.join("C:\\Users\\domin\\Downloads\\testLM\\FRONTIERNeXt\\.kilo\\mcp\\server.js");
function mcpStorageDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "frontier-mcp-test-"));
}
const server = spawn("node", [serverPath], {
  stdio: ["pipe", "pipe", "pipe"],
  env: {
    ...process.env,
    FRONTIER_MCP_TRUSTED_CALLER_ID: "agent:studio",
    FRONTIER_MCP_TEST_MODE: "1",
    FRONTIER_MCP_STORAGE_DIR: mcpStorageDir(),
  },
});

let stdoutBuf = "";
server.stdout.on("data", (d) => { stdoutBuf += d.toString(); });
server.stderr.on("data", (d) => { process.stderr.write("[SERVER] " + d.toString()); });

function sendAndWait(obj, timeoutMs = 5000) {
  return new Promise((resolve, reject) => {
    const line = JSON.stringify(obj) + "\n";
    server.stdin.write(line);

    const start = Date.now();
    const check = () => {
      const idx = stdoutBuf.indexOf("\n");
      if (idx >= 0) {
        const line = stdoutBuf.substring(0, idx);
        stdoutBuf = stdoutBuf.substring(idx + 1);
        try {
          resolve(JSON.parse(line));
        } catch (e) {
          reject(new Error("Parse error: " + line));
        }
        return;
      }
      if (Date.now() - start > timeoutMs) {
        reject(new Error("Timeout waiting for response to: " + obj.method));
        return;
      }
      setTimeout(check, 100);
    };
    check();
  });
}

async function main() {
  const results = [];

  try {
    // Initialize
    const init = await sendAndWait({
      jsonrpc: "2.0", id: 1, method: "initialize",
      params: {
        protocolVersion: "2024-11-05",
        capabilities: {},
        clientInfo: { name: "test", version: "1.0" },
      },
    });
    results.push({ test: "initialize", pass: !!init.result?.serverInfo?.name });

    // Initialized notification
    server.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "initialized", params: {} }) + "\n");

    // tools/list
    const list = await sendAndWait({ jsonrpc: "2.0", id: 2, method: "tools/list" });
    const tools = (list.result?.tools || []).map((t) => t.name);
    results.push({ test: "tools/list", pass: tools.length >= 10, detail: `${tools.length} tools` });

    // combat.simulate
    const sim = await sendAndWait({
      jsonrpc: "2.0", id: 3, method: "tools/call",
      params: { name: "combat.simulate", arguments: { attacker: { troops: 10, iron: 100, fuel: 100, commanderBonus: 30 }, defender: { defenseLevel: 3, commanderBonus: 10 }, biome: "plains", seed: 42 } },
    });
    const simData = JSON.parse(sim.result.content[0].text);
    results.push({ test: "combat.simulate", pass: !!simData.winner && typeof simData.attackerPower === "number" });

    // combat.montecarlo
    const mc = await sendAndWait({
      jsonrpc: "2.0", id: 4, method: "tools/call",
      params: { name: "combat.montecarlo", arguments: { attacker: { troops: 10, iron: 100, fuel: 100, commanderBonus: 30 }, defender: { defenseLevel: 3 }, trials: 100, seed: 42 } },
    });
    const mcData = JSON.parse(mc.result.content[0].text);
    results.push({ test: "combat.montecarlo", pass: mcData.trials === 100 && typeof mcData.attackerWinRate === "number" });

    // territory.listPlots
    const tp = await sendAndWait({
      jsonrpc: "2.0", id: 5, method: "tools/call",
      params: { name: "territory.listPlots", arguments: { playerId: "p1", limit: 3 } },
    });
    const tpData = JSON.parse(tp.result.content[0].text);
    results.push({ test: "territory.listPlots", pass: tpData.plots.length === 3 && tpData.total === 21000 });

    // territory.projectYield
    const ty = await sendAndWait({
      jsonrpc: "2.0", id: 6, method: "tools/call",
      params: { name: "territory.projectYield", arguments: { plotId: "p1", hours: 24, richness: 80 } },
    });
    const tyData = JSON.parse(ty.result.content[0].text);
    results.push({ test: "territory.projectYield", pass: typeof tyData.projectedYield === "number" });

    // economy.simulate
    const es = await sendAndWait({
      jsonrpc: "2.0", id: 7, method: "tools/call",
      params: { name: "economy.simulate", arguments: { days: 30, ascendPerDay: 10, startingBalance: 100 } },
    });
    const esData = JSON.parse(es.result.content[0].text);
    results.push({ test: "economy.simulate", pass: esData.days === 30 && typeof esData.endingBalance === "number" });

    // economy.healthScore
    const eh = await sendAndWait({
      jsonrpc: "2.0", id: 8, method: "tools/call",
      params: { name: "economy.healthScore", arguments: { treasury: 5000, dailyIncome: 100, dailyExpenses: 50 } },
    });
    const ehData = JSON.parse(eh.result.content[0].text);
    results.push({ test: "economy.healthScore", pass: typeof ehData.score === "number" && !!ehData.grade });

    // commander.profile
    const cp = await sendAndWait({
      jsonrpc: "2.0", id: 9, method: "tools/call",
      params: { name: "commander.profile", arguments: { commanderId: "c1", tier: "sentinel", xp: 7500 } },
    });
    const cpData = JSON.parse(cp.result.content[0].text);
    results.push({ test: "commander.profile", pass: cpData.level >= 2 && cpData.masteryTier === "Veteran" });

    // commander.inherit
    const ci = await sendAndWait({
      jsonrpc: "2.0", id: 10, method: "tools/call",
      params: {
        name: "commander.inherit",
        arguments: {
          parent1: { tier: "sentinel", dnaTraits: { INT: 70, LDR: 60, AGG: 30, LOY: 70, ADP: 50, ENG: 60, LOG: 50, DIP: 40, TAC: 50, RES: 60 } },
          parent2: { tier: "reaper", dnaTraits: { INT: 40, LDR: 50, AGG: 80, LOY: 30, ADP: 40, ENG: 45, LOG: 50, DIP: 20, TAC: 70, RES: 35 } },
          method: "average",
        },
      },
    });
    const ciData = JSON.parse(ci.result.content[0].text);
    results.push({ test: "commander.inherit", pass: ciData.dnaTotal > 0 && ciData.withinBudget === (ciData.dnaTotal <= 500) });

    // nft.lookup
    const nft = await sendAndWait({
      jsonrpc: "2.0", id: 11, method: "tools/call",
      params: { name: "nft.lookup", arguments: { nftId: "cmd-abc123", network: "testnet" } },
    });
    const nftData = JSON.parse(nft.result.content[0].text);
    results.push({ test: "nft.lookup", pass: nftData.standard === "arc3" && nftData.metadataUrl.includes("#arc3") });

    // chain.localnetStatus
    const cl = await sendAndWait({
      jsonrpc: "2.0", id: 12, method: "tools/call",
      params: { name: "chain.localnetStatus", arguments: {} },
    });
    const clData = JSON.parse(cl.result.content[0].text);
    results.push({ test: "chain.localnetStatus", pass: clData.network === "localnet" && clData.simulator === true && clData.asaIdAuthoritative === false });

    // Error: unknown tool
    const err = await sendAndWait({
      jsonrpc: "2.0", id: 13, method: "tools/call",
      params: { name: "nonexistent.tool", arguments: {} },
    });
    results.push({ test: "error handling", pass: err.error && err.error.code === -32601 });

    // Error: unsupported network
    const netErr = await sendAndWait({
      jsonrpc: "2.0", id: 14, method: "tools/call",
      params: { name: "nft.lookup", arguments: { nftId: "c1", network: "mainnet" } },
    });
    results.push({ test: "network restriction", pass: netErr.error && netErr.error.message.includes("mainnet") });

    // --- Authorization denial tests (fresh server instances) ---

    // Auth deny: no trusted caller (FRONTIER_MCP_TRUSTED_CALLER_ID unset)
    const noCallerEnv = { ...process.env };
    delete noCallerEnv.FRONTIER_MCP_TRUSTED_CALLER_ID;
    delete noCallerEnv.FRONTIER_MCP_TEST_MODE;
    noCallerEnv.FRONTIER_MCP_STORAGE_DIR = mcpStorageDir();
    const noCallerServer = spawn("node", [serverPath], {
      stdio: ["pipe", "pipe", "pipe"],
      env: noCallerEnv,
    });
    let noCallerBuf = "";
    noCallerServer.stdout.on("data", (d) => { noCallerBuf += d.toString(); });
    function noCallerSend(obj, timeoutMs = 5000) {
      return new Promise((resolve, reject) => {
        noCallerServer.stdin.write(JSON.stringify(obj) + "\n");
        const start = Date.now();
        const check = () => {
          const idx = noCallerBuf.indexOf("\n");
          if (idx >= 0) {
            const line = noCallerBuf.substring(0, idx);
            noCallerBuf = noCallerBuf.substring(idx + 1);
            try { resolve(JSON.parse(line)); } catch (e) { reject(new Error("Parse: " + line)); }
            return;
          }
          if (Date.now() - start > timeoutMs) { reject(new Error("Timeout")); return; }
          setTimeout(check, 100);
        };
        check();
      });
    }
    const ncInit = await noCallerSend({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "test", version: "1.0" } } });
    noCallerServer.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "initialized", params: {} }) + "\n");
    const ncCall = await noCallerSend({
      jsonrpc: "2.0", id: 2, method: "tools/call",
      params: { name: "combat.simulate", arguments: { attacker: { troops: 1 }, defender: { defenseLevel: 1 } } },
    });
    results.push({ test: "auth deny: no trusted caller", pass: ncCall.error && ncCall.error.message.includes("authorization_required") });
    noCallerServer.stdin.end();
    noCallerServer.kill();

    // Auth deny: trusted caller but no grants (FRONTIER_MCP_TRUSTED_CALLER_ID set, no TEST_MODE)
    const unAuthServer = spawn("node", [serverPath], {
      stdio: ["pipe", "pipe", "pipe"],
      env: { ...process.env, FRONTIER_MCP_TRUSTED_CALLER_ID: "agent:unknown", FRONTIER_MCP_TEST_MODE: "0", FRONTIER_MCP_STORAGE_DIR: mcpStorageDir() },
    });
    let unAuthBuf = "";
    unAuthServer.stdout.on("data", (d) => { unAuthBuf += d.toString(); });
    function unAuthSend(obj, timeoutMs = 5000) {
      return new Promise((resolve, reject) => {
        unAuthServer.stdin.write(JSON.stringify(obj) + "\n");
        const start = Date.now();
        const check = () => {
          const idx = unAuthBuf.indexOf("\n");
          if (idx >= 0) {
            const line = unAuthBuf.substring(0, idx);
            unAuthBuf = unAuthBuf.substring(idx + 1);
            try { resolve(JSON.parse(line)); } catch (e) { reject(new Error("Parse: " + line)); }
            return;
          }
          if (Date.now() - start > timeoutMs) { reject(new Error("Timeout")); return; }
          setTimeout(check, 100);
        };
        check();
      });
    }
    const uaInit = await unAuthSend({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "test", version: "1.0" } } });
    unAuthServer.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "initialized", params: {} }) + "\n");
    const uaCall = await unAuthSend({
      jsonrpc: "2.0", id: 2, method: "tools/call",
      params: { name: "combat.simulate", arguments: { attacker: { troops: 1 }, defender: { defenseLevel: 1 } } },
    });
    results.push({ test: "auth deny: no grants", pass: uaCall.error && uaCall.error.message.includes("authorization_denied") });
    unAuthServer.stdin.end();
    unAuthServer.kill();

  } catch (e) {
    results.push({ test: "FATAL", pass: false, detail: e.message });
  }

  server.stdin.end();
  server.kill();

  console.log("\n=== MCP SERVER VERIFICATION RESULTS ===");
  let passCount = 0;
  for (const r of results) {
    const mark = r.pass ? "PASS" : "FAIL";
    if (r.pass) passCount++;
    console.log(`${mark}: ${r.test}${r.detail ? " (" + r.detail + ")" : ""}`);
  }
  console.log(`\n${passCount}/${results.length} tests passed`);

  process.exit(passCount === results.length ? 0 : 1);
}

main().catch((e) => {
  console.error("FATAL:", e.message);
  server.kill();
  process.exit(1);
});
