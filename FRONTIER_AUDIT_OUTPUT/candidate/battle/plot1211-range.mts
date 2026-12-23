/** Read-only: which human plots are within attack range of each AI faction's plots? (AI_ATTACK_RANGE 0.11 rad, raider ×1.4) */
import { createRequire } from "node:module"; import { readFileSync } from "node:fs"; import { sphereDistance } from "./siege.ts";
const APP = "C:/Users/domin/Downloads/testLM/FRONTIERNeXt/artifacts/frontier-al"; const pg = createRequire(APP + "/package.json")("pg");
const c = new pg.Client({ host: "127.0.0.1", port: 5544, user: "postgres", password: JSON.parse(readFileSync(APP + "/.local/state.json", "utf8")).pgPassword, database: "frontier" });
await c.connect(); await c.query("BEGIN READ ONLY");
const rows = (await c.query(`select p.plot_id, p.lat, p.lng, p.owner_type, p.defense_level, coalesce(o.name, p.owner_id) owner from parcels p left join players o on o.id = p.owner_id where p.owner_id is not null`)).rows;
await c.query("ROLLBACK"); await c.end();
const ai = rows.filter((r: any) => r.owner_type === "ai"), human = rows.filter((r: any) => r.owner_type === "player"); const out: string[] = [];
out.push(`live playtest database (read-only): ${ai.length} AI plots, ${human.length} human plots`);
for (const f of ["NEXUS-7", "KRONOS", "VANGUARD", "SPECTRE"]) {
  const mine = ai.filter((r: any) => r.owner === f); const range = f === "VANGUARD" ? 0.11 * 1.4 : 0.11;
  const inRange = human.filter((h: any) => mine.some((m: any) => sphereDistance(m.lat, m.lng, h.lat, h.lng) <= range));
  out.push(`${f.padEnd(8)} (${mine.length} plots, attack range ${range.toFixed(3)} rad): human plots in range = ${inRange.length}${inRange.length ? " → " + inRange.map((h: any) => `#${h.plot_id} (${h.owner}, defence ${h.defense_level})`).join(", ") : ""}`);
}
console.log(out.join("\n"));
