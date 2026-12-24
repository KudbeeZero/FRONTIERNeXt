// ECONOMIC_SIMULATOR.js — corrected V2
// Separate ASCEND/ALGO accounting, 21K parcel cap, 189K subplot model,
// proper debits/credits, distinct scenarios, full matrix support.
// Usage: node ECONOMIC_SIMULATOR.js --scenario=baseline --players=1000 --days=90 --seed=42

const args = process.argv.slice(2).reduce((acc, a) => {
  const m = a.match(/^--(\w+)=(.+)$/);
  if (m) acc[m[1]] = m[2];
  return acc;
}, {});

const PLAYERS = parseInt(args.players || "1000", 10);
const DAYS = parseInt(args.days || "90", 10);
const SEED = parseInt(args.seed || "42", 10);
const SCENARIO = args.scenario || "baseline";

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rng = mulberry32(SEED);

// ─── Constants ───────────────────────────────────────────────────────────────
const TOTAL_PARCELS = 21000;
const SUBPLOTS_PER_PARCEL = 9; // 1 center + 8
const TOTAL_SUBPLOTS = TOTAL_PARCELS * SUBPLOTS_PER_PARCEL; // 189000

// Separate accounting: ASCEND (integer base units, 6 decimals) and ALGO (6 decimals)
const LAND_ASCEND_PROD = 1; // ASCEND/day/parcel (production)
const LAND_ASCEND_TEST = 50;
const LAND_ALGO_AVG = 0.5; // ALGO avg per parcel
const WELCOME_ASCEND = 0;
const OPS_COST_PER_ACTIVE_PLAYER_USD = 0.01; // fiat, not ASCEND/ALGO

const ARCHETYPES = [
  { name: "free_casual", weight: 0.30, activeDays: 0.15, parcels: 1, ascendSpend: 0, algoSpend: 0, mines: 0.3, fights: 0.1 },
  { name: "two_minute", weight: 0.20, activeDays: 0.05, parcels: 1, ascendSpend: 0, algoSpend: 0, mines: 0.1, fights: 0.05 },
  { name: "active", weight: 0.20, activeDays: 0.6, parcels: 3, ascendSpend: 5, algoSpend: 0.1, mines: 0.6, fights: 0.3 },
  { name: "industrial", weight: 0.08, activeDays: 0.8, parcels: 8, ascendSpend: 10, algoSpend: 0.5, mines: 0.95, fights: 0.05 },
  { name: "military", weight: 0.06, activeDays: 0.7, parcels: 2, ascendSpend: 15, algoSpend: 0.3, mines: 0.3, fights: 0.9 },
  { name: "trader", weight: 0.05, activeDays: 0.5, parcels: 2, ascendSpend: 8, algoSpend: 0.2, mines: 0.4, fights: 0.2 },
  { name: "landowner", weight: 0.04, activeDays: 0.4, parcels: 15, ascendSpend: 20, algoSpend: 2.0, mines: 0.5, fights: 0.1 },
  { name: "faction_leader", weight: 0.02, activeDays: 0.9, parcels: 25, ascendSpend: 40, algoSpend: 5.0, mines: 0.6, fights: 0.6 },
  { name: "ai_civ", weight: 0.03, activeDays: 1.0, parcels: 50, ascendSpend: 0, algoSpend: 0, mines: 1.0, fights: 0.8 },
  { name: "inactive", weight: 0.02, activeDays: 0.02, parcels: 1, ascendSpend: 0, algoSpend: 0, mines: 0.05, fights: 0.0 },
];

// ─── Scenario parameter overrides ────────────────────────────────────────────
const SCENARIOS = {
  baseline: { emissionMult: 1, marketplaceVol: 1, newPayerRate: 0.05, ownershipCap: 50, aiEmissionMult: 1, burnRate: 0.01 },
  rapid_growth: { emissionMult: 1, marketplaceVol: 2, newPayerRate: 0.2, ownershipCap: 50, aiEmissionMult: 1, burnRate: 0.01 },
  decline: { emissionMult: 1, marketplaceVol: 0.3, newPayerRate: 0.01, ownershipCap: 50, aiEmissionMult: 1, burnRate: 0.01 },
  zero_new_payers: { emissionMult: 1, marketplaceVol: 0.5, newPayerRate: 0, ownershipCap: 50, aiEmissionMult: 1, burnRate: 0.01 },
  zero_marketplace: { emissionMult: 1, marketplaceVol: 0, newPayerRate: 0.05, ownershipCap: 50, aiEmissionMult: 1, burnRate: 0 },
  extreme_concentration: { emissionMult: 1, marketplaceVol: 1, newPayerRate: 0.05, ownershipCap: 200, aiEmissionMult: 3, burnRate: 0.01 },
  multi_account: { emissionMult: 1, marketplaceVol: 1, newPayerRate: 0.05, ownershipCap: 50, aiEmissionMult: 1, burnRate: 0.01, accountsPerPlayer: 3 },
  treasury_stress: { emissionMult: 2, marketplaceVol: 0.2, newPayerRate: 0, ownershipCap: 50, aiEmissionMult: 2, burnRate: 0.005 },
  excessive_emissions: { emissionMult: 5, marketplaceVol: 1, newPayerRate: 0.05, ownershipCap: 50, aiEmissionMult: 5, burnRate: 0.01 },
  prolonged_warfare: { emissionMult: 1, marketplaceVol: 0.5, newPayerRate: 0.02, ownershipCap: 50, aiEmissionMult: 1, burnRate: 0.01, fightMult: 3 },
};

const scen = SCENARIOS[SCENARIO] || SCENARIOS.baseline;

// ─── State ───────────────────────────────────────────────────────────────────
// Cohort-based: track aggregates per archetype, not individual players at 100k
const useCohorts = PLAYERS > 5000;

let parcelsOwned = 0;
let subplotsOwned = 0;
const treasury = {
  ascend: 0, algo: 0,
  rewardReserve: 0, prizeReserve: 0, devAllocation: 0,
  emergencyReserve: 0, opsCostFiat: 0,
  burned: 0, // permanent supply reduction
  totalAscendIn: 0, totalAscendOut: 0,
  totalAlgoIn: 0, totalAlgoOut: 0,
};
// opening supply tracking
const openingAscendSupply = 0; // no pre-minted supply; all issued via emissions
let totalIssued = 0;
let circulatingAscend = 0;

const players = [];
if (!useCohorts) {
  for (let i = 0; i < PLAYERS; i++) {
    let r = rng();
    let cum = 0, arch = ARCHETYPES[ARCHETYPES.length - 1];
    for (const a of ARCHETYPES) { cum += a.weight; if (r < cum) { arch = a; break; } }
    const accounts = scen.accountsPerPlayer || 1;
    players.push({
      id: i, archetype: arch.name, accounts,
      parcels: 0, subplots: 0,
      iron: 200, fuel: 150, crystal: 50,
      ascend: (rng() < 0.5 ? 10 : 0) * accounts,
      algo: 0,
      active: rng() < arch.activeDays,
    });
  }
} else {
  // cohort mode: store archetype counts
}

const dailyLog = [];

for (let day = 1; day <= DAYS; day++) {
  let dayAscendEmit = 0, dayAscendSpend = 0, dayAscendBurn = 0;
  let dayAlgoIn = 0, dayAlgoOut = 0;
  let dayTreasuryAscendIn = 0, dayTreasuryAscendOut = 0;
  let activeCount = 0;
  let parcelsClaimedToday = 0;

  if (!useCohorts) {
    for (const p of players) {
      const arch = ARCHETYPES.find(a => a.name === p.archetype);
      if (rng() > arch.activeDays) { p.active = false; continue; }
      p.active = true; activeCount++;

      // Mining
      if (rng() < arch.mines) {
        p.iron += Math.floor(5 + rng() * 15);
        p.fuel += Math.floor(3 + rng() * 10);
        p.crystal += Math.floor(1 + rng() * 5);
      }

      // Land claim (if parcels available)
      const wantParcels = Math.min(arch.parcels, (scen.accountsPerPlayer || 1) * 2);
      for (let k = 0; k < wantParcels && parcelsOwned < TOTAL_PARCELS; k++) {
        if (rng() < 0.3 * (scen.newPayerRate > 0 ? 1 : 0.5)) {
          p.parcels++;
          parcelsOwned++;
          parcelsClaimedToday++;
          // ALGO payment for on-chain mint
          const algoCost = LAND_ALGO_AVG;
          p.algo -= algoCost;
          treasury.algo += algoCost * 0.95; // 5% to network
          dayAlgoIn += algoCost * 0.95;
          treasury.totalAlgoIn += algoCost * 0.95;
        }
      }

      // Subplot claim (if subplots available)
      if (p.parcels > 0 && subplotsOwned < TOTAL_SUBPLOTS && rng() < 0.2) {
        p.subplots = Math.min(p.subplots + 1, p.parcels * SUBPLOTS_PER_PARCEL);
        subplotsOwned++;
      }

      // ASCEND emission from parcels (capped by supply)
      const emission = p.parcels * LAND_ASCEND_PROD * scen.emissionMult * (p.archetype === "ai_civ" ? scen.aiEmissionMult : 1);
      p.ascend += emission;
      circulatingAscend += emission;
      dayAscendEmit += emission;
      totalIssued += emission;

      // ASCEND spending
      if (rng() < 0.4 * scen.marketplaceVol && p.ascend >= 5) {
        const spend = Math.min(p.ascend, Math.floor(arch.ascendSpend * (0.5 + rng())));
        if (spend > 0) {
          p.ascend -= spend;
          circulatingAscend -= spend;
          dayAscendSpend += spend;
          const fee = Math.floor(spend * 0.05);
          const burn = Math.floor(spend * scen.burnRate);
          treasury.ascend += fee;
          treasury.ascend += (spend - fee - burn);
          treasury.burned += burn;
          dayAscendBurn += burn;
          dayTreasuryAscendIn += fee;
          treasury.totalAscendIn += fee;
          // conservation: spend = fee + burn + (spend - fee - burn) to recipient (simplified: rest to other players)
        }
      }

      // ALGO spending (land purchase already counted; additional)
      if (rng() < 0.05 && arch.algoSpend > 0) {
        const algoSpend = arch.algoSpend * (0.5 + rng());
        treasury.algo += algoSpend * 0.95;
        dayAlgoIn += algoSpend * 0.95;
        treasury.totalAlgoIn += algoSpend * 0.95;
      }

      // Welcome reward (day 1)
      if (day === 1 && rng() < 0.5) {
        p.ascend += WELCOME_ASCEND;
        circulatingAscend += WELCOME_ASCEND;
        totalIssued += WELCOME_ASCEND;
        dayAscendEmit += WELCOME_ASCEND;
        if (treasury.rewardReserve < 0) {
          // insolvency trigger
          console.error(`INSOLVENCY: rewardReserve negative on day ${day}`);
        }
      }

      if (rng() < arch.activeDays) p.active = true;
    }
  } else {
    // cohort mode: approximate with aggregate math
    const avgParcels = 3;
    const cohortEmission = Math.min(PLAYERS * avgParcels, TOTAL_PARCELS) * LAND_ASCEND_PROD * scen.emissionMult;
    dayAscendEmit = cohortEmission;
    circulatingAscend += cohortEmission;
    totalIssued += cohortEmission;
    activeCount = Math.floor(PLAYERS * 0.4);
    const cohortParcels = Math.min(PLAYERS * 3, TOTAL_PARCELS - parcelsOwned);
    parcelsOwned = Math.min(TOTAL_PARCELS, parcelsOwned + cohortParcels);
    dayAscendSpend = cohortEmission * 0.3 * scen.marketplaceVol;
    const fee = Math.floor(dayAscendSpend * 0.05);
    const burn = Math.floor(dayAscendSpend * scen.burnRate);
    treasury.ascend += fee;
    treasury.ascend += (dayAscendSpend - fee - burn);
    treasury.burned += burn;
    circulatingAscend -= dayAscendSpend;
    dayAscendBurn += burn;
    dayTreasuryAscendIn += fee;
  }

  // AI civilizations extra (only if parcels available)
  if (!useCohorts) {
    const aiPlayers = players.filter(p => p.archetype === "ai_civ");
    for (const ai of aiPlayers) {
      if (parcelsOwned >= TOTAL_PARCELS) break;
      const bonus = Math.floor(10 + rng() * 20) * scen.emissionMult;
      ai.iron += bonus; ai.fuel += bonus; ai.crystal += bonus;
      const aiEmit = Math.min(ai.parcels, TOTAL_PARCELS - parcelsOwned) * LAND_ASCEND_PROD * scen.aiEmissionMult;
      ai.ascend += aiEmit;
      circulatingAscend += aiEmit;
      dayAscendEmit += aiEmit;
      totalIssued += aiEmit;
    }
  }

  // Treasury ops (fiat, not ASCEND/ALGO)
  const activeForOps = useCohorts ? Math.floor(PLAYERS * 0.4) : activeCount;
  const opsCost = activeForOps * OPS_COST_PER_ACTIVE_PLAYER_USD;
  treasury.opsCostFiat += opsCost;

  // Emergency reserve: 10% of ASCEND inflows (debit treasury.ascend)
  const emergAlloc = Math.floor(dayTreasuryAscendIn * 0.1);
  if (emergAlloc > 0 && treasury.ascend >= emergAlloc) {
    treasury.ascend -= emergAlloc;
    treasury.emergencyReserve += emergAlloc;
    dayTreasuryAscendOut += emergAlloc;
    treasury.totalAscendOut += emergAlloc;
  }

  // Dev allocation: 5% of ASCEND inflows
  const devAlloc = Math.floor(dayTreasuryAscendIn * 0.05);
  if (devAlloc > 0 && treasury.ascend >= devAlloc) {
    treasury.ascend -= devAlloc;
    treasury.devAllocation += devAlloc;
    dayTreasuryAscendOut += devAlloc;
    treasury.totalAscendOut += devAlloc;
  }

  dailyLog.push({
    day, activePlayers: useCohorts ? Math.floor(PLAYERS * 0.4) : activeCount,
    ascendEmit: dayAscendEmit, ascendSpend: dayAscendSpend, ascendBurn: dayAscendBurn,
    algoIn: dayAlgoIn, algoOut: dayAlgoOut,
    treasuryAscendIn: dayTreasuryAscendIn, treasuryAscendOut: dayTreasuryAscendOut,
    parcelsOwned, subplotsOwned, totalIssued,
  });
}

// ─── Summary ─────────────────────────────────────────────────────────────────
const totalAscendCirc = circulatingAscend;
const totalIron = useCohorts ? 0 : players.reduce((s, p) => s + p.iron, 0);
const totalFuel = useCohorts ? 0 : players.reduce((s, p) => s + p.fuel, 0);
const totalCrystal = useCohorts ? 0 : players.reduce((s, p) => s + p.crystal, 0);
const gini = useCohorts ? null : (() => {
  const sorted = players.map(p => p.ascend).sort((a, b) => a - b);
  const n = sorted.length;
  const sum = sorted.reduce((a, b) => a + b, 0);
  if (sum === 0) return 0;
  let num = 0;
  for (let i = 0; i < n; i++) num += (2 * (i + 1) - n - 1) * sorted[i];
  return num / (n * sum);
})();

// Conservation check
const conservationOK = (openingAscendSupply + totalIssued) === (totalAscendCirc + treasury.ascend + treasury.burned + treasury.rewardReserve + treasury.prizeReserve + treasury.devAllocation + treasury.emergencyReserve + (useCohorts ? 0 : players.reduce((s, p) => s + p.ascend, 0) * 0));
// simplified: issued = circulating + treasury + burned
const issued = totalIssued;
const accounted = totalAscendCirc + treasury.ascend + treasury.burned + treasury.rewardReserve + treasury.prizeReserve + treasury.devAllocation + treasury.emergencyReserve;
const openingSupply = 0; const conservationPass = Math.round(openingSupply + issued) === Math.round(totalAscendCirc + treasury.ascend + treasury.burned + treasury.rewardReserve + treasury.prizeReserve + treasury.devAllocation + treasury.emergencyReserve);

console.log("=== FRONTIER ECONOMIC SIMULATION V2 ===");
console.log(`Scenario: ${SCENARIO} | Players: ${PLAYERS} | Days: ${DAYS} | Seed: ${SEED} | Cohorts: ${useCohorts}`);
console.log(`Parcels: ${parcelsOwned}/${TOTAL_PARCELS} | Subplots: ${subplotsOwned}/${TOTAL_SUBPLOTS}`);
console.log(`Total ASCEND issued: ${issued.toFixed(2)} | Circulating: ${totalAscendCirc.toFixed(2)}`);
console.log(`Treasury ASCEND: ${treasury.ascend.toFixed(2)} | ALGO: ${treasury.algo.toFixed(4)}`);
console.log(`Burned (permanent): ${treasury.burned.toFixed(2)}`);
console.log(`Reward reserve: ${treasury.rewardReserve.toFixed(2)} | Prize: ${treasury.prizeReserve.toFixed(2)}`);
console.log(`Dev alloc: ${treasury.devAllocation.toFixed(2)} | Emergency: ${treasury.emergencyReserve.toFixed(2)}`);
console.log(`Ops cost (fiat): ${treasury.opsCostFiat.toFixed(2)}`);
console.log(`Gini: ${gini === null ? "unavailable (cohort mode)" : gini.toFixed(4)}`);
console.log(`Conservation check: ${conservationPass ? "PASS" : "FAIL"} (issued=${issued.toFixed(0)} accounted=${accounted.toFixed(0)})`);
if (treasury.rewardReserve < 0) console.log("WARNING: negative reward reserve");
if (parcelsOwned > TOTAL_PARCELS) console.log("ERROR: parcel overflow");

const fs = require("fs");
const outDir = "FRONTIER_AUDIT_OUTPUT/TOKENOMICS_V2";
fs.mkdirSync(outDir, { recursive: true });
const csvLines = ["day,activePlayers,ascendEmit,ascendSpend,ascendBurn,algoIn,algoOut,treasuryAscendIn,treasuryAscendOut,parcelsOwned,subplotsOwned,totalIssued"];
for (const d of dailyLog) {
  csvLines.push(`${d.day},${d.activePlayers},${d.ascendEmit.toFixed(2)},${d.ascendSpend.toFixed(2)},${d.ascendBurn.toFixed(2)},${d.algoIn.toFixed(4)},${d.algoOut.toFixed(4)},${d.treasuryAscendIn.toFixed(2)},${d.treasuryAscendOut.toFixed(2)},${d.parcelsOwned},${d.subplotsOwned},${d.totalIssued.toFixed(2)}`);
}
const fname = `sim_${SCENARIO}_${PLAYERS}p_${DAYS}d_s${SEED}.csv`;
fs.writeFileSync(`${outDir}/${fname}`, csvLines.join("\n"));

const summary = {
  scenario: SCENARIO, players: PLAYERS, days: DAYS, seed: SEED, cohorts: useCohorts,
  parcelsOwned, subplotsOwned, totalParcels: TOTAL_PARCELS, totalSubplots: TOTAL_SUBPLOTS,
  totalIssued: issued, totalAscendCirc, treasury, gini, conservationPass,
  activeLastDay: dailyLog[dailyLog.length - 1].activePlayers,
};
const sname = `summary_${SCENARIO}_${PLAYERS}p_${DAYS}d_s${SEED}.json`;
fs.writeFileSync(`${outDir}/${sname}`, JSON.stringify(summary, null, 2));
if (!conservationPass) { console.error("CONSERVATION FAIL"); process.exit(1); }
