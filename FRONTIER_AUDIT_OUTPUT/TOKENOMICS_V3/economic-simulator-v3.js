// economic-simulator-v3.js — FRONTIER Tokenomics V3 double-entry economic simulator
// Independent circulating supply tracking, land scarcity, fault-safe conservation.
// Usage: node economic-simulator-v3.js --scenario=baseline --players=1000 --days=90 --seed=42

const { Ledger, MICRO } = require("./ledger-engine.js");
const fs = require("fs");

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

// ─── Constants (labeled per engineering spec) ─────────────────────────────────
const TOTAL_PARCELS = 21000;                      // ACTUAL_REPOSITORY_CONSTANT
const SUBPLOTS_PER_PARCEL = 9;                    // ACTUAL_REPOSITORY_CONSTANT (1 center + 8)
const TOTAL_SUBPLOTS = TOTAL_PARCELS * SUBPLOTS_PER_PARCEL; // 189000
const MICRO_ASCEND = BigInt(MICRO);
const ASCEND_PER_DAY_PARCEL = BigInt(MICRO);      // 1 ASCEND/day/parcel (production) — OWNER_DECISION
const LAND_ALGO_AVG_MICRO = BigInt(500000);       // 0.5 ALGO average — HYPOTHETICAL_ASSUMPTION
const WELCOME_ASCEND = BigInt(10 * MICRO);        // 10 ASCEND — OWNER_DECISION

// Scenario parameter overrides
const SCENARIOS = {
  baseline: { emissionMult: 1, marketplaceVol: 1, newPayerRate: 0.05, fightMult: 1, aiEmissionMult: 1, burnRate: 0.01, accountsPerPlayer: 1 },
  rapid_growth: { emissionMult: 1, marketplaceVol: 2, newPayerRate: 0.2, fightMult: 1, aiEmissionMult: 1, burnRate: 0.01, accountsPerPlayer: 1 },
  decline: { emissionMult: 1, marketplaceVol: 0.3, newPayerRate: 0.01, fightMult: 1, aiEmissionMult: 1, burnRate: 0.01, accountsPerPlayer: 1 },
  zero_new_payers: { emissionMult: 1, marketplaceVol: 0.5, newPayerRate: 0, fightMult: 1, aiEmissionMult: 1, burnRate: 0.01, accountsPerPlayer: 1 },
  zero_marketplace: { emissionMult: 1, marketplaceVol: 0, newPayerRate: 0.05, fightMult: 1, aiEmissionMult: 1, burnRate: 0, accountsPerPlayer: 1 },
  extreme_concentration: { emissionMult: 1, marketplaceVol: 1, newPayerRate: 0.05, fightMult: 1, aiEmissionMult: 3, burnRate: 0.01, accountsPerPlayer: 1 },
  multi_account: { emissionMult: 1, marketplaceVol: 1, newPayerRate: 0.05, fightMult: 1, aiEmissionMult: 1, burnRate: 0.01, accountsPerPlayer: 3 },
  treasury_stress: { emissionMult: 2, marketplaceVol: 0.2, newPayerRate: 0, fightMult: 1, aiEmissionMult: 2, burnRate: 0.005, accountsPerPlayer: 1 },
  excessive_emissions: { emissionMult: 5, marketplaceVol: 1, newPayerRate: 0.05, fightMult: 1, aiEmissionMult: 5, burnRate: 0.01, accountsPerPlayer: 1 },
  prolonged_warfare: { emissionMult: 1, marketplaceVol: 0.5, newPayerRate: 0.02, fightMult: 3, aiEmissionMult: 1, burnRate: 0.01, accountsPerPlayer: 1 },
};
const scen = SCENARIOS[SCENARIO] || SCENARIOS.baseline;

// ─── Archetypes with labeled parameters ──────────────────────────────────────
const ARCHETYPES = [
  { name: "free_casual", weight: 0.30, activeDays: 0.15, parcels: 1, spendAscendMicro: BigInt(0), spendAlgoMicro: BigInt(0), mines: 0.3, fights: 0.1 },
  { name: "two_minute", weight: 0.20, activeDays: 0.05, parcels: 1, spendAscendMicro: BigInt(0), spendAlgoMicro: BigInt(0), mines: 0.1, fights: 0.05 },
  { name: "active", weight: 0.20, activeDays: 0.6, parcels: 3, spendAscendMicro: BigInt(5 * MICRO), spendAlgoMicro: BigInt(0), mines: 0.6, fights: 0.3 },
  { name: "industrial", weight: 0.08, activeDays: 0.8, parcels: 8, spendAscendMicro: BigInt(10 * MICRO), spendAlgoMicro: BigInt(0), mines: 0.95, fights: 0.05 },
  { name: "military", weight: 0.06, activeDays: 0.7, parcels: 2, spendAscendMicro: BigInt(15 * MICRO), spendAlgoMicro: BigInt(0), mines: 0.3, fights: 0.9 },
  { name: "trader", weight: 0.05, activeDays: 0.5, parcels: 2, spendAscendMicro: BigInt(8 * MICRO), spendAlgoMicro: BigInt(0), mines: 0.4, fights: 0.2 },
  { name: "landowner", weight: 0.04, activeDays: 0.4, parcels: 15, spendAscendMicro: BigInt(20 * MICRO), spendAlgoMicro: BigInt(0), mines: 0.5, fights: 0.1 },
  { name: "faction_leader", weight: 0.02, activeDays: 0.9, parcels: 25, spendAscendMicro: BigInt(40 * MICRO), spendAlgoMicro: BigInt(0), mines: 0.6, fights: 0.6 },
  { name: "ai_civ", weight: 0.03, activeDays: 1.0, parcels: 50, spendAscendMicro: BigInt(0), spendAlgoMicro: BigInt(0), mines: 1.0, fights: 0.8 },
  { name: "inactive", weight: 0.02, activeDays: 0.02, parcels: 1, spendAscendMicro: BigInt(0), spendAlgoMicro: BigInt(0), mines: 0.05, fights: 0.0 },
];

// ─── Ledger setup ────────────────────────────────────────────────────────────
const L = new Ledger();
L.playerIds = [];
L.parcelsOwned = 0;
L.subplotsOwned = 0;

function createAccount(id, type, currency) { return L.createAccount(id, type, currency); }

// Opening balances: every player starts with free Commander + 200 iron/150 fuel/50 crystal + welcome ASCEND
const openingAscend = BigInt(0);

// Create issuance source (can go negative — represents authorized supply creation)
createAccount("authorized_issuance", "issuance", "ASCEND");
createAccount("external_deposits", "issuance", "ALGO");
createAccount("treasury_ascend", "treasury", "ASCEND");
createAccount("treasury_algo", "treasury", "ALGO");
createAccount("burned_sink", "sink", "ASCEND");
createAccount("reward_reserve", "reserve", "ASCEND");
createAccount("dev_allocation", "reserve", "ASCEND");
createAccount("emergency_reserve", "reserve", "ASCEND");
createAccount("marketplace_escrow", "reserve", "ASCEND");
createAccount("network_fee_expense", "expense", "ASCEND");

// Total tracked issuance (authoritative, not derived)
let totalIssued = 0n;

// Player state
class Player {
  constructor(id, arch) {
    this.id = id; this.archetype = arch.name;
    this.parcels = 0; this.subplots = 0;
    this.accounts = scen.accountsPerPlayer || 1;
    this.active = false;
    this.daysActive = 0;
  }
}
const players = [];

function pickArch() {
  let r = rng(); let cum = 0, arch = ARCHETYPES[ARCHETYPES.length - 1];
  for (const a of ARCHETYPES) { cum += a.weight; if (r < cum) { arch = a; break; } }
  return arch;
}

// Create players with opening balances
for (let i = 0; i < PLAYERS; i++) {
  const arch = pickArch();
  const p = new Player(`p${i}`, arch);
  createAccount(`p${i}_ascend`, "player", "ASCEND");
  createAccount(`p${i}_algo`, "player", "ALGO");
  L.playerIds.push(`p${i}_ascend`);
  players.push(p);
  // Welcome reward (day 1 initialization — issuance)
  if (rng() < 0.5) {
    L.post({ id: `welcome_${i}`, day: 0, currency: "ASCEND", debit: "authorized_issuance", credit: `p${i}_ascend`, amount: WELCOME_ASCEND, category: "issuance_welcome", scenario: SCENARIO, ruleset: "v3" });
    totalIssued += WELCOME_ASCEND;
  }
  // External ALGO deposit (funded wallet, not game creation)
  L.post({ id: `algo_deposit_${i}`, day: 0, currency: "ALGO", debit: "external_deposits", credit: `p${i}_algo`, amount: BigInt(5000000), category: "external_deposit", scenario: SCENARIO, ruleset: "v3" });
}

// ─── Simulation ──────────────────────────────────────────────────────────────
const dailyLog = [];
let conservationFailures = 0;

for (let day = 1; day <= DAYS; day++) {
  let dayAscendEmit = 0n, dayAscendSpend = 0n, dayAscendBurn = 0n;
  let dayAlgoIn = 0n, dayTreasuryAscendIn = 0n, dayTreasuryAscendOut = 0n;
  let activeCount = 0;

  for (const p of players) {
    const arch = ARCHETYPES.find(a => a.name === p.archetype);
    if (rng() > arch.activeDays) { p.active = false; continue; }
    p.active = true; activeCount++;

    // Mining (gameplay resources — tracked qualitatively, not currency)
    if (rng() < arch.mines) {
      // iron/fuel/crystal — not in ledger (non-currency)
    }

    // Land claim (if parcels available & new payer rate allows)
    while (p.parcels < arch.parcels && L.parcelsOwned < TOTAL_PARCELS && rng() < 0.3 * scen.newPayerRate) {
      p.parcels++;
      L.parcelsOwned++;
      const pi = players.indexOf(p);
      // ALGO payment for on-chain mint
      const algoCost = LAND_ALGO_AVG_MICRO;
      L.post({ id: `land_${day}_${p.id}`, day, currency: "ALGO", debit: `p${pi}_algo`, credit: "treasury_algo", amount: algoCost, category: "land_purchase", scenario: SCENARIO, ruleset: "v3" });
      dayAlgoIn += algoCost;
    }

    // Subplot claim
    if (p.parcels > 0 && L.subplotsOwned < TOTAL_SUBPLOTS && rng() < 0.2) {
      p.subplots = Math.min(p.subplots + 1, p.parcels * SUBPLOTS_PER_PARCEL);
      L.subplotsOwned++;
    }

    // ASCEND emission from parcels (capped by supply)
    const emission = BigInt(p.parcels) * ASCEND_PER_DAY_PARCEL * BigInt(Math.round(scen.emissionMult * 100)) / BigInt(100) * (p.archetype === "ai_civ" ? BigInt(Math.round(scen.aiEmissionMult * 100)) / BigInt(100) : 1n);
    if (emission > 0n) {
      L.post({ id: `emit_${day}_${p.id}`, day, currency: "ASCEND", debit: "authorized_issuance", credit: `p${players.indexOf(p)}_ascend`, amount: emission, category: "emission_land", scenario: SCENARIO, ruleset: "v3" });
      totalIssued += emission;
      dayAscendEmit += emission;
    }

    // ASCEND spending (marketplace)
    if (rng() < 0.4 * scen.marketplaceVol) {
      const bal = L.getBalance(`p${players.indexOf(p)}_ascend`);
      if (bal >= BigInt(5 * MICRO)) {
        const maxSpendASCEND = Math.floor(Number(arch.spendAscendMicro / BigInt(MICRO)) * (0.5 + rng()));
        const spendASCEND = Math.min(maxSpendASCEND, Number(bal / BigInt(MICRO)));
        const spendMicro = BigInt(spendASCEND) * BigInt(MICRO);
        if (spendMicro > 0n) {
        const fee = spendMicro * BigInt(5) / BigInt(100); // 5% marketplace fee
        const burn = spendMicro * BigInt(Math.round(scen.burnRate * 100)) / BigInt(100);
        const seller = spendMicro - fee - burn;
        // Buyer pays
        L.post({ id: `mp_buy_${day}_${p.id}`, day, currency: "ASCEND", debit: `p${players.indexOf(p)}_ascend`, credit: "marketplace_escrow", amount: spendMicro, category: "marketplace_purchase", scenario: SCENARIO, ruleset: "v3" });
        // Escrow splits: fee to treasury, burn to sink, remainder to seller (simplified: same buyer as seller not allowed; use treasury as seller proxy)
        L.post({ id: `mp_split_${day}_${p.id}`, day, currency: "ASCEND", debit: "marketplace_escrow", credit: "treasury_ascend", amount: fee, category: "marketplace_fee", scenario: SCENARIO, ruleset: "v3" });
        if (burn > 0n) {
          L.post({ id: `mp_burn_${day}_${p.id}`, day, currency: "ASCEND", debit: "marketplace_escrow", credit: "burned_sink", amount: burn, category: "burn", scenario: SCENARIO, ruleset: "v3" });
          dayAscendBurn += burn;
        }
        // Remainder to treasury as seller proxy (P2P would credit another player; simplified)
        L.post({ id: `mp_settle_${day}_${p.id}`, day, currency: "ASCEND", debit: "marketplace_escrow", credit: "treasury_ascend", amount: seller, category: "marketplace_settlement", scenario: SCENARIO, ruleset: "v3" });
        dayAscendSpend += spendMicro;
        dayTreasuryAscendIn += fee + seller;
      }
    }
  }

    // Military spending
    if (rng() < arch.fights * 0.3 * scen.fightMult) {
      const cost = BigInt(10 * MICRO); // sabotage cost
      const bal = L.getBalance(`p${players.indexOf(p)}_ascend`);
      if (bal >= cost) {
        L.post({ id: `mil_${day}_${p.id}`, day, currency: "ASCEND", debit: `p${players.indexOf(p)}_ascend`, credit: "treasury_ascend", amount: cost, category: "military_spending", scenario: SCENARIO, ruleset: "v3" });
        dayAscendSpend += cost;
        dayTreasuryAscendIn += cost;
      }
    }

    p.daysActive++;
  }

  // AI civilizations emission (only if parcels available)
  for (const ai of players.filter(p => p.archetype === "ai_civ")) {
    if (L.parcelsOwned >= TOTAL_PARCELS) break;
    const aiEmit = BigInt(ai.parcels) * ASCEND_PER_DAY_PARCEL * BigInt(Math.round(scen.aiEmissionMult * 100)) / BigInt(100);
    if (aiEmit > 0n) {
      const aiIndex = players.indexOf(ai);
      L.post({ id: `emit_ai_${day}_${ai.id}`, day, currency: "ASCEND", debit: "authorized_issuance", credit: `p${aiIndex}_ascend`, amount: aiEmit, category: "emission_ai", scenario: SCENARIO, ruleset: "v3" });
      totalIssued += aiEmit;
      dayAscendEmit += aiEmit;
    }
  }

  // Treasury allocations (emergency 10%, dev 5% of inflows)
  const emergAlloc = dayTreasuryAscendIn * BigInt(10) / BigInt(100);
  if (emergAlloc > 0n && L.getBalance("treasury_ascend") >= emergAlloc) {
    L.post({ id: `emerg_${day}`, day, currency: "ASCEND", debit: "treasury_ascend", credit: "emergency_reserve", amount: emergAlloc, category: "treasury_allocation", scenario: SCENARIO, ruleset: "v3" });
    dayTreasuryAscendOut += emergAlloc;
  }
  const devAlloc = dayTreasuryAscendIn * BigInt(5) / BigInt(100);
  if (devAlloc > 0n && L.getBalance("treasury_ascend") >= devAlloc) {
    L.post({ id: `dev_${day}`, day, currency: "ASCEND", debit: "treasury_ascend", credit: "dev_allocation", amount: devAlloc, category: "treasury_allocation", scenario: SCENARIO, ruleset: "v3" });
    dayTreasuryAscendOut += devAlloc;
  }

  // Conservation check after every day
  const circulating = L.sumPlayerBalances(L.playerIds);
  const treasury = L.getBalance("treasury_ascend");
  const burned = L.getBalance("burned_sink");
  const reserved = L.getBalance("reward_reserve") + L.getBalance("dev_allocation") + L.getBalance("emergency_reserve") + L.getBalance("marketplace_escrow");
  const accounted = circulating + treasury + burned + reserved;
  if (accounted !== totalIssued) {
    conservationFailures++;
    console.error(`CONSERVATION_FAIL day ${day}: issued=${totalIssued} accounted=${accounted} diff=${accounted - totalIssued}`);
    process.exit(1);
  }

  dailyLog.push({ day, activePlayers: activeCount, ascendEmit: dayAscendEmit.toString(), ascendSpend: dayAscendSpend.toString(), ascendBurn: dayAscendBurn.toString(), parcelsOwned: L.parcelsOwned, subplotsOwned: L.subplotsOwned, totalIssued: totalIssued.toString(), circulating: circulating.toString() });
}

// Final replay check
if (!L.replay()) {
  console.error("FINAL_REPLAY_MISMATCH");
  process.exit(1);
}

console.log("=== FRONTIER ECONOMIC SIMULATION V3 ===");
console.log(`Scenario: ${SCENARIO} | Players: ${PLAYERS} | Days: ${DAYS} | Seed: ${SEED}`);
console.log(`Parcels: ${L.parcelsOwned}/${TOTAL_PARCELS} | Subplots: ${L.subplotsOwned}/${TOTAL_SUBPLOTS}`);
console.log(`Total ASCEND issued: ${totalIssued.toString()}`);
console.log(`Conservation failures: ${conservationFailures}`);
console.log(`Ledger replay: PASS`);
console.log(`Journal entries: ${L.journal.length}`);

const outDir = process.cwd();
fs.mkdirSync(outDir, { recursive: true });
const csvLines = ["day,activePlayers,ascendEmitMicro,ascendSpendMicro,ascendBurnMicro,parcelsOwned,subplotsOwned,totalIssuedMicro,circulatingMicro"];
for (const d of dailyLog) {
  csvLines.push(`${d.day},${d.activePlayers},${d.ascendEmit},${d.ascendSpend},${d.ascendBurn},${d.parcelsOwned},${d.subplotsOwned},${d.totalIssued},${d.circulating}`);
}
fs.writeFileSync(`sim_${SCENARIO}_${PLAYERS}p_${DAYS}d_s${SEED}.csv`, csvLines.join("\n"));
console.log(`Wrote sim_${SCENARIO}_${PLAYERS}p_${DAYS}d_s${SEED}.csv`);
