/**
 * EXPERIMENT, not the game's battle engine and not used by it (engine.spec.ts keeps it that way).
 * A battle that is really fought, tick by tick, so a replay could show what happened instead of staging it.
 * Whole numbers only, one seeded source of chance kept in the state: the same launch and orders give the same battle on every machine.
 */
export const RULES = "battle-rules/2-experiment.1";
export const TICK_SECONDS = 5, MAX_TICKS = 120, CHECKPOINT_EVERY = 10;
export type Side = "attacker" | "defender";
export type Phase = "deployment" | "approach" | "recon" | "detection" | "defence" | "weapons" | "positioning" | "breach" | "retreat" | "resolution" | "aftermath";
export type Kind = "wing_launched" | "conditions" | "scouted" | "detected" | "fire" | "shield_hit" | "shield_down" | "armor_hit" | "wing_lost" | "work_lost" | "order" | "retreat" | "outcome";
export interface Launch { id: string; seed: number; attackerPower: number; defenderPower: number; troops: number; works: { type: "turret" | "shield_gen" | "fortress"; level: number }[]; radar: boolean }
export type Order = { tick: number; side: Side; do: "press" | "hold" | "focus_works" | "retreat" };
/** Who may learn of it: one side's scouting stays its own. */
export interface Event { seq: number; tick: number; phase: Phase; kind: Kind; side: Side | null; to: "all" | Side; n: Record<string, number>; text: string }
export interface State {
  rules: string; id: string; tick: number; phase: Phase; chance: number; seq: number; fortune: number; found: boolean; over: "attacker_wins" | "defender_wins" | null; stance: Record<Side, Order["do"]>;
  wings: { troops: number; strength: number }[]; full: number; shield: number; shieldFull: number; armor: number; armorFull: number; works: { type: string; level: number; armor: number }[]; retreat: boolean;
}

const UNIT = 1000; // one point of strength
const next = (s: State) => { s.chance = (s.chance + 0x6d2b79f5) | 0; let t = Math.imul(s.chance ^ (s.chance >>> 15), 1 | s.chance); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return (t ^ (t >>> 14)) >>> 0; };
const between = (s: State, a: number, b: number) => a + Math.floor((next(s) / 4294967296) * (b - a + 1));
const sum = (l: number[]) => l.reduce((x, y) => x + y, 0);

export function start(l: Launch): State {
  if (![l.attackerPower, l.defenderPower, l.seed].every((x) => Number.isFinite(x) && x >= 0) || !Number.isInteger(l.troops) || l.troops < 1 || l.troops > 10_000) throw new Error("not a launch");
  const s: State = { rules: RULES, id: l.id, tick: 0, phase: "deployment", chance: l.seed | 0, seq: 0, fortune: 0, found: false, over: null, stance: { attacker: "press", defender: "hold" }, wings: [], full: 0, shield: 0, shieldFull: 0, armor: 0, armorFull: 0, works: [], retreat: false };
  // The first draw is the one the present engine makes, so both know the same fortune.
  s.fortune = between(s, -10, 10);
  s.full = Math.round(l.attackerPower * UNIT * (100 + s.fortune) / 100);
  const wings = Math.min(5, Math.max(1, Math.round(l.troops / 2))), total = Math.round(l.defenderPower * UNIT);
  for (let i = 0; i < wings; i++) s.wings.push({ troops: Math.floor(l.troops / wings) + (i < l.troops % wings ? 1 : 0), strength: Math.floor(s.full / wings) + (i < s.full % wings ? 1 : 0) });
  // Shields and works are a part of the defence the present rules already give, not something on top.
  const shields = sum(l.works.filter((w) => w.type === "shield_gen").map((w) => w.level)), others = l.works.filter((w) => w.type !== "shield_gen");
  s.shield = s.shieldFull = Math.min(Math.floor(total * 0.4), shields * 5 * UNIT);
  const left = total - s.shield, each = Math.floor(left / (others.length + 2));
  s.works = others.map((w) => ({ type: w.type, level: w.level, armor: each })); s.armor = s.armorFull = left - each * others.length;
  return s;
}
export function step(before: State, orders: readonly Order[]): { state: State; events: Event[] } {
  if (before.over) return { state: before, events: [] };
  const s = structuredClone(before), told: Event[] = []; s.tick += 1;
  const say = (kind: Kind, side: Side | null, text: string, n: Record<string, number> = {}, to: Event["to"] = "all") => told.push({ seq: s.seq++, tick: s.tick, phase: s.phase, kind, side, to, n, text });
  const force = () => sum(s.wings.map((w) => w.strength)), wall = () => s.shield + s.armor + sum(s.works.map((w) => w.armor));
  for (const o of orders) if (o.tick === s.tick) { s.stance[o.side] = o.do; say("order", o.side, `${o.side} orders: ${o.do.replace("_", " ")}`, {}, o.side); if (o.do === "retreat" && o.side === "attacker") s.retreat = true; }
  const end = (won: boolean) => { s.phase = "resolution"; s.over = won ? "attacker_wins" : "defender_wins"; say("outcome", won ? "attacker" : "defender", won ? "The defence is broken" : "The attack is beaten off", { attack: force(), defence: wall() }); };

  if (s.tick === 1) { s.phase = "deployment"; s.wings.forEach((w, i) => say("wing_launched", "attacker", `Wing ${i + 1} lifts off`, { wing: i, troops: w.troops, strength: w.strength }, "attacker")); return { state: s, events: told }; }
  if (s.tick <= 6) { s.phase = "approach"; if (s.tick === 2) say("conditions", null, `Conditions ${s.fortune >= 0 ? "favour" : "hinder"} the attack`, { percent: s.fortune }, "attacker"); return { state: s, events: told }; }
  if (s.tick <= 9) { s.phase = s.tick === 9 ? "detection" : "recon"; if (s.tick === 8) say("scouted", "attacker", `Scouts count ${s.works.length} works`, { works: s.works.length }, "attacker"); if (!s.found && between(s, 1, 100) <= (s.tick === 9 ? 100 : 45)) { s.found = true; say("detected", "defender", "The wings are seen", { wings: s.wings.length }); } return { state: s, events: told }; }
  if (s.retreat) { s.phase = "retreat"; say("retreat", "attacker", "The wings turn back"); end(false); return { state: s, events: told }; }

  // Both fire at once, from what stood at the start of the tick. Losses follow strength, so the stronger side grows safer: no coin is thrown at the end.
  const a = force(), d = wall(), rate = 60, spread = () => between(s, 970, 1030);
  let hitD = Math.floor((a * rate * spread()) / 1_000_000), hitA = Math.floor((d * rate * spread()) / 1_000_000);
  if (s.stance.attacker === "hold") { hitD = Math.floor(hitD * 0.9); hitA = Math.floor(hitA * 0.9); }
  s.phase = s.tick < 14 ? "defence" : s.shield > 0 ? "weapons" : s.works.length ? "positioning" : "breach";
  say("fire", null, "Both sides fire", { attack: a, defence: d });
  if (s.shield > 0) { const x = Math.min(s.shield, hitD); s.shield -= x; hitD -= x; say("shield_hit", "defender", "The shield takes the fire", { taken: x, left: s.shield }); if (!s.shield) say("shield_down", "defender", "The shield is down"); }
  if (hitD > 0 && s.works.length && (s.stance.attacker === "focus_works" || s.armor * 2 < s.armorFull)) { const w = s.works[0], x = Math.min(w.armor, hitD); w.armor -= x; hitD -= x; if (!w.armor) { s.works.shift(); say("work_lost", "defender", `${w.type === "turret" ? "A turret" : "The fortress"} falls silent`, { level: w.level }); } }
  if (hitD > 0) { let x = Math.min(s.armor, hitD); s.armor -= x; hitD -= x; while (hitD > 0 && s.works.length) { const w = s.works[0]; x = Math.min(w.armor, hitD); w.armor -= x; hitD -= x; if (!w.armor) { s.works.shift(); say("work_lost", "defender", "A work is overrun", { level: w.level }); } } say("armor_hit", "defender", "The walls are hit", { left: s.armor }); }
  while (hitA > 0 && s.wings.length) { const w = s.wings[0], x = Math.min(w.strength, hitA); w.strength -= x; hitA -= x; if (!w.strength) { s.wings.shift(); say("wing_lost", "attacker", "A wing is lost", { troops: w.troops, left: s.wings.length }); } }
  const a2 = force(), d2 = wall();
  if (d2 * 100 <= s.full * 2 || d2 === 0) end(a2 > d2); else if (a2 * 100 < s.full * 12 && a2 < d2) { s.phase = "retreat"; say("retreat", "attacker", "The last wings turn back", { left: a2 }); end(false); } else if (s.tick >= MAX_TICKS) end(a2 > d2);
  return { state: s, events: told };
}

/** A short print of a state, to compare machines and to find the first tick where two runs part. */
export function printOf(x: unknown): string { const t = JSON.stringify(x); let a = 0xdeadbeef, b = 0x41c6ce57; for (let i = 0; i < t.length; i++) { const c = t.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); } a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909); b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909); return ((b >>> 0).toString(16).padStart(8, "0") + (a >>> 0).toString(16).padStart(8, "0")); }
export interface Record2 { rules: string; launch: Launch; orders: Order[]; events: Event[]; checkpoints: { state: State; print: string }[]; end: State }
export function fight(launch: Launch, orders: Order[] = [], from: State = start(launch)): Record2 {
  let s = from; const told: Event[] = [], checkpoints: Record2["checkpoints"] = [];
  while (!s.over) { const r = step(s, orders); s = r.state; told.push(...r.events); if (s.tick % CHECKPOINT_EVERY === 0 || s.over) checkpoints.push({ state: s, print: printOf(s) }); }
  return { rules: RULES, launch, orders, events: told, checkpoints, end: s };
}
/** Fights it again and names the first checkpoint that differs. */
export function verify(r: Record2): string | null {
  if (r.rules !== RULES) return "other rules"; const again = fight(r.launch, r.orders);
  for (const [i, c] of again.checkpoints.entries()) if (r.checkpoints[i]?.print !== c.print || printOf(r.checkpoints[i].state) !== c.print) return `differs by tick ${c.state.tick}`;
  return printOf(again.events) === printOf(r.events) ? null : "the events differ";
}
export const seenBy = (r: Record2, who: Side | "spectator"): Event[] => r.events.filter((e) => e.to === "all" || e.to === who).map((e) => (who === "spectator" ? { ...e, n: {} } : e));
