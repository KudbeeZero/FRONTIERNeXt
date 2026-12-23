/**
 * Sabotage / EMP restoration — DRY RUN (Claude). READ ONLY: every query runs inside `BEGIN READ ONLY`; nothing is written to any
 * database. Produces a report of affected plots, original values, proposed restored values and the evidence for each.
 *
 * Why damage can exist (truth matrix M09/M10; server/storage/db.ts executeSpecialAttack + debuff cleanup):
 *  - sabotage wrote yield_multiplier = max(0.1, x0.5); one cleanup doubled it back, capped at 2.0. Repeat sabotage halved again
 *    but only one restore ran, and a plot above x2.0 lost the excess  -> permanent LOSS of yield multiplier.
 *  - EMP wrote defense_level = max(1, d-2); cleanup added +2 once (cap 10). Repeat EMP lost 2 more -> permanent LOSS of defence;
 *    EMP on a defence-1 plot was floored at 1 and then received a free +2  -> a GAIN.
 *
 * A restoration is only PROPOSED when (a) the plot has sabotage/EMP evidence (a special_attack event naming it, or a debuff
 * marker), AND (b) its own history proves what the value should be (yield: "upgraded yield" events + Data Centre as built;
 * defence: "upgraded defense" events + structure grants, capped at 10), AND (c) the stored value is below that proof.
 * Anything weaker is REVIEW (never a guess). Gains are reported, not restored.
 *
 *   node --import tsx tools/gameplay-restoration-dryrun.mts   (env: DRYRUN_DB=frontier  DRYRUN_PORT=5544  DRYRUN_PW_FILE=<file>)
 */
import { createRequire } from "node:module";
import { readFileSync, writeFileSync } from "node:fs";
import { dataCentreContribution, STRUCTURE_DEFENCE_LEVELS } from "../candidate/modifiers.ts";

const APP = "C:/Users/domin/Downloads/testLM/FRONTIERNeXt/artifacts/frontier-al";
const pg = createRequire(APP + "/package.json")("pg");
const DB = process.env.DRYRUN_DB ?? "frontier", PORT = Number(process.env.DRYRUN_PORT ?? 5544);
if (!/^[a-z0-9_]+$/.test(DB)) throw new Error("bad database name");
const password = process.env.DRYRUN_PW_FILE ? readFileSync(process.env.DRYRUN_PW_FILE, "utf8").trim() : JSON.parse(readFileSync(APP + "/.local/state.json", "utf8")).pgPassword;
const DEFENCE_CAP = 10, EPS = 1e-6, now = Date.now();

type Improvement = { type: string; level: number };
interface Row { id: string; plot_id: number; owner_type: string | null; owner_name: string | null; yield_multiplier: number; defense_level: number; storage_capacity: number; improvements: Improvement[]; sabotage_debuff_until: string | null; emp_debuff_until: string | null }
type Verdict = "RESTORE" | "REVIEW" | "NO_DAMAGE" | "GAIN";
interface Finding { plotId: number; owner: string; kind: "sabotage" | "emp"; verdict: Verdict; field: "yield_multiplier" | "defense_level"; original: number; proposed: number | null; evidence: string[]; note: string }

const client = new pg.Client({ host: "127.0.0.1", port: PORT, user: "postgres", password, database: DB });
await client.connect();
await client.query("BEGIN READ ONLY");
try {
  const rows: Row[] = (await client.query(`select p.id, p.plot_id, p.owner_type, o.name as owner_name, p.yield_multiplier, p.defense_level, p.storage_capacity, p.improvements, p.sabotage_debuff_until, p.emp_debuff_until
                                            from parcels p left join players o on o.id = p.owner_id`)).rows;
  const byId = new Map(rows.map((r) => [r.id, r]));
  const ev = (await client.query(`select parcel_id, type, description, ts from game_events where parcel_id is not null and (type = 'special_attack' or (type = 'upgrade' and description ~ 'upgraded (yield|defense) at plot'))`)).rows as { parcel_id: string; type: string; description: string; ts: string }[];

  const attacks = new Map<string, { sabotage: number[]; emp: number[] }>(), yieldUp = new Map<string, number>(), defUp = new Map<string, number>();
  for (const e of ev) {
    if (e.type === "special_attack") {
      const a = attacks.get(e.parcel_id) ?? { sabotage: [], emp: [] };
      if (/sabotage/i.test(e.description)) a.sabotage.push(Number(e.ts)); else if (/\bEMP\b/i.test(e.description)) a.emp.push(Number(e.ts));
      attacks.set(e.parcel_id, a);
    } else if (/upgraded yield/.test(e.description)) yieldUp.set(e.parcel_id, (yieldUp.get(e.parcel_id) ?? 0) + 1);
    else if (/upgraded defense/.test(e.description)) defUp.set(e.parcel_id, (defUp.get(e.parcel_id) ?? 0) + 1);
  }

  const findings: Finding[] = [];
  const level = (r: Row, t: string) => (r.improvements ?? []).filter((i) => i.type === t).reduce((s, i) => s + i.level, 0);
  const when = (ts: number[]) => ts.map((t) => new Date(t).toISOString().slice(0, 16)).join(", ");

  for (const r of rows) {
    const a = attacks.get(r.id) ?? { sabotage: [], emp: [] };
    const sabMarker = r.sabotage_debuff_until != null, empMarker = r.emp_debuff_until != null;
    const owner = r.owner_name ?? r.owner_type ?? "unowned";

    // ── sabotage → yield multiplier ──
    if (a.sabotage.length || sabMarker || r.yield_multiplier < 1 - EPS) {
      const evidence: string[] = [];
      if (a.sabotage.length) evidence.push(`${a.sabotage.length} sabotage event(s): ${when(a.sabotage)}`);
      if (sabMarker) evidence.push(`sabotage_debuff_until set (${new Date(Number(r.sabotage_debuff_until)).toISOString()})`);
      if (r.yield_multiplier < 1 - EPS) evidence.push(`yield_multiplier ${r.yield_multiplier} < 1 (only sabotage can lower it below 1)`);
      const ups = yieldUp.get(r.id) ?? 0, dc = dataCentreContribution(level(r, "data_centre"), "as-built-cumulative");
      const expected = Math.round((1 + 0.2 * ups + dc) * 1e4) / 1e4;
      const active = sabMarker && Number(r.sabotage_debuff_until) > now;
      evidence.push(`history: ${ups} 'upgraded yield' event(s) + Data Centre ${dc.toFixed(2)} => expected x${expected}`);
      let verdict: Verdict, proposed: number | null = null, note: string;
      if (active) { verdict = "REVIEW"; note = "sabotage still ACTIVE: the cleanup will restore it; re-run after expiry."; }
      else if (!a.sabotage.length && !sabMarker) { verdict = r.yield_multiplier < expected - EPS ? "RESTORE" : "REVIEW"; proposed = verdict === "RESTORE" ? expected : null; note = "multiplier below 1 with no event ledger; base 1.0 is provable only when no upgrades are recorded."; if (verdict === "RESTORE" && ups > 0) { verdict = "REVIEW"; proposed = null; note = "below 1 but upgrade history exists and no sabotage event: unprovable, needs the owner."; } }
      else if (r.yield_multiplier < expected - EPS) { verdict = "RESTORE"; proposed = expected; note = "stored value is below what the plot's own upgrade history proves."; }
      else if (r.yield_multiplier > expected + EPS) { verdict = "REVIEW"; note = "stored value is ABOVE the history-derived value (events may be incomplete); no restoration."; }
      else { verdict = "NO_DAMAGE"; note = "stored value equals the history-derived value."; }
      findings.push({ plotId: r.plot_id, owner, kind: "sabotage", verdict, field: "yield_multiplier", original: r.yield_multiplier, proposed, evidence, note });
    }

    // ── EMP → defence level ──
    if (a.emp.length || empMarker) {
      const evidence: string[] = [];
      if (a.emp.length) evidence.push(`${a.emp.length} EMP event(s): ${when(a.emp)}`);
      if (empMarker) evidence.push(`emp_debuff_until set (${new Date(Number(r.emp_debuff_until)).toISOString()})`);
      const ups = defUp.get(r.id) ?? 0, structures = Object.entries(STRUCTURE_DEFENCE_LEVELS).reduce((s, [t, per]) => s + per * level(r, t), 0);
      const base0 = r.owner_type === "ai" ? 2 : 1;
      const expected = Math.min(DEFENCE_CAP, base0 + ups + structures);
      evidence.push(`history: base ${base0} + ${ups} 'upgraded defense' event(s) + structures ${structures} (capped ${DEFENCE_CAP}) => expected ${expected}`);
      const active = empMarker && Number(r.emp_debuff_until) > now;
      let verdict: Verdict, proposed: number | null = null, note: string;
      if (active) { verdict = "REVIEW"; note = "EMP still ACTIVE: the cleanup will add +2 back; re-run after expiry."; }
      else if (r.defense_level < expected) { verdict = "RESTORE"; proposed = expected; note = "stored defence is below what the plot's own history proves."; }
      else if (r.defense_level > expected) { verdict = "GAIN"; note = "stored defence is ABOVE the history (the free +2 after an EMP at defence 1). Reported, not restored: owner decision whether to trim."; }
      else { verdict = "NO_DAMAGE"; note = "stored value equals the history-derived value."; }
      findings.push({ plotId: r.plot_id, owner, kind: "emp", verdict, field: "defense_level", original: r.defense_level, proposed, evidence, note });
    }
  }

  // plots whose structures exceed the stored defence WITHOUT any EMP evidence: the cap, not damage (owner decision #4)
  const capped = rows.filter((r) => !(attacks.get(r.id)?.emp.length) && r.emp_debuff_until == null && r.defense_level >= DEFENCE_CAP && Object.entries(STRUCTURE_DEFENCE_LEVELS).reduce((s, [t, per]) => s + per * level(r, t), 0) + 1 > DEFENCE_CAP).map((r) => r.plot_id);

  const count = (v: Verdict) => findings.filter((f) => f.verdict === v).length;
  const summary = {
    database: DB, scannedPlots: rows.length, specialAttackEvents: ev.filter((e) => e.type === "special_attack").length,
    plotsWithDebuffMarkers: rows.filter((r) => r.sabotage_debuff_until != null || r.emp_debuff_until != null).length,
    plotsWithMultiplierBelow1: rows.filter((r) => r.yield_multiplier < 1 - EPS).length,
    findings: findings.length, proposedRestorations: count("RESTORE"), review: count("REVIEW"), noDamage: count("NO_DAMAGE"), gains: count("GAIN"),
    cappedNotDamage: capped,
  };
  const out = { generatedAt: new Date(now).toISOString(), mode: "DRY RUN — read only, nothing written", summary, findings };
  console.log(JSON.stringify(out, null, 1));
  if (process.env.DRYRUN_OUT) writeFileSync(process.env.DRYRUN_OUT, JSON.stringify(out, null, 1));
} finally {
  await client.query("ROLLBACK");
  await client.end();
}
