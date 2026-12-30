/** The showcase page: a few quiet controls around the settlement. Officers here are invented; what they would change is worked out by the game's own experimental rules (shared/officers.ts). */
import { ATTRIBUTE_INFO, DUTIES, dutyEffect, overallOf, pointsEarned, promotionOf, rankOf, ratingsOf, recommend, SPECIALISATIONS, specialisationOf, type Duty, type QualLevels } from "@shared/officers";
import type { CommanderTier } from "@shared/schema";
import { LAYOUT, showcase, type Hour, type Quality, type Showcase, type View } from "./showcase";

interface Officer { id: string; name: string; tier: CommanderTier; rank: number; focus: string; quals: QualLevels; post: { cell: number; duty: Duty } }
const OFFICERS: Officer[] = [
  { id: "varga", name: "Ilse Varga", tier: "sentinel", rank: 2, focus: "planetary_governor", quals: { planetary_governor: 1 }, post: { cell: 4, duty: "territory" } },
  { id: "kael", name: "Idris Kael", tier: "sentinel", rank: 1, focus: "energy_specialist", quals: { power_architect: 1 }, post: { cell: 2, duty: "power_plant" } },
  { id: "reyk", name: "Tomas Reyk", tier: "reaper", rank: 1, focus: "industrial_strategist", quals: { iron_commander: 2 }, post: { cell: 5, duty: "mine" } },
  { id: "solberg", name: "Nara Solberg", tier: "phantom", rank: 1, focus: "research_director", quals: { research_pioneer: 1 }, post: { cell: 0, duty: "research_facility" } },
  { id: "okoro", name: "Dayo Okoro", tier: "sentinel", rank: 0, focus: "guardian", quals: {}, post: { cell: 8, duty: "garrison" } },
];
const INFO: Record<(typeof LAYOUT)[number], { name: string; line: string; duty: Duty | null; real: boolean }> = {
  headquarters: { name: "Command Headquarters", line: "The heart of the territory. Its level caps every other building.", duty: "territory", real: true },
  power_plant: { name: "Fusion Power Plant", line: "Eight magnetic coils hold a star in the middle. Supplies power and refines fuel.", duty: "power_plant", real: true },
  mine: { name: "Industrial Mine", line: "A bucket-wheel excavator works the pit; the belt carries ore up to the crusher.", duty: "mine", real: true },
  farm: { name: "Agricultural Biodomes", line: "Stepped gardens under glass, and growing towers fed from one tank.", duty: "farm", real: true },
  warehouse: { name: "Trade Station", line: "Storage hall, container yard with a travelling crane, and a pad for traders.", duty: "warehouse", real: true },
  research_facility: { name: "Research Laboratory", line: "A specimen turns under the dome; the dish listens for what comes next.", duty: "research_facility", real: true },
  armory: { name: "Armory", line: "Three vaults between earth walls. Missiles wait on racks outside.", duty: null, real: false },
  academy: { name: "Officer Academy", line: "Lecture hall behind tall fins, drill ground in front.", duty: null, real: false },
  defence: { name: "Defensive Battery", line: "One great rail gun, two quick guns, two shield emitters.", duty: "garrison", real: false },
};
const HQ = ["", "Initial outpost", "Command facility", "Fortified headquarters"];
const VIEWS: [View, string][] = [["orbit", "Planet"], ["region", "Region"], ["territory", "Territory"], ["settlement", "Settlement"]];
const COLOURS: [string, string][] = [["Frontier", "#c8651b"], ["NEXUS-7", "#4fc3f7"], ["KRONOS", "#a78bfa"], ["VANGUARD", "#f472b6"], ["SPECTRE", "#34d399"]];

const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const h = (tag: string, props: Record<string, unknown> = {}, ...kids: (Node | string)[]) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(props)) if (k.startsWith("on")) e.addEventListener(k.slice(2), v as EventListener); else if (k === "html") e.innerHTML = String(v); else e.setAttribute(k, String(v)); e.append(...kids); return e; };

/** FRONTIER's rank marks, as in the game's RankInsignia. */
export function insignia(rank: number): string {
  const tone = rank < 3 ? "#cbd5e1" : rank < 6 ? "#f0c674" : "#fde68a", bars = rank < 3 ? rank + 1 : 0, orbits = rank >= 3 && rank < 6 ? rank - 2 : 0, points = rank >= 6 ? rank - 5 : 0;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="48" height="48" role="img" aria-label="${rankOf(rank).name}"><path d="M24 2 43 9v15c0 11-8 18-19 22C13 42 5 35 5 24V9z" fill="${rank < 3 ? "#0f1c33" : "#2a2110"}" stroke="${tone}" stroke-width="2" stroke-linejoin="round"/>${Array.from({ length: bars }, (_, i) => `<path d="M13 ${31 - i * 8} 24 ${26 - i * 8} 35 ${31 - i * 8}" fill="none" stroke="${tone}" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/>`).join("")}${orbits ? `<circle cx="24" cy="23" r="5.5" fill="${tone}"/>${Array.from({ length: orbits }, (_, i) => `<ellipse cx="24" cy="23" rx="13" ry="4.6" fill="none" stroke="${tone}" stroke-width="1.7" transform="rotate(${[-24, 36, 90][i]} 24 23)"/>`).join("")}` : ""}${points ? `<path d="M12 33h24" stroke="${tone}" stroke-width="2.6"/>${Array.from({ length: points }, (_, i) => { const x = 24 + (i - (points - 1) / 2) * 7.4; return `<path d="M${x} 13l3 7.5-3 7.5-3-7.5z" fill="${tone}"/>`; }).join("")}` : ""}</svg>`;
}
function career(o: Officer) {
  const r = rankOf(o.rank), xp = r.xp + 40, focus = SPECIALISATIONS.find((s) => s.id === o.focus)!, allocation = recommend({ tier: o.tier, from: {}, points: pointsEarned(xp), cap: r.cap, focus }), ratings = ratingsOf(o.tier, allocation);
  return { r, xp, ratings, overall: overallOf(ratings), spec: specialisationOf(ratings).primary };
}
const gain = (o: Officer, duty: Duty) => { const e = dutyEffect(career(o).ratings, o.quals, duty), what = DUTIES[duty].what; return duty === "garrison" ? (e.defense ? "+1 defence level" : "no bonus yet") : `+${(e.total / 100).toFixed(1)}% ${what}${e.defense ? ", +1 defence level" : ""}`; };

let s: Showcase;
/** Set only in the copy that opens by double-click (script/labPage.cjs). */
const packed = (window as unknown as { PLANET?: string }).PLANET;
const portrait = (tier: CommanderTier) => (packed ? `art/${tier}.png` : `/nft/commanders/${tier}.png`);
function card() {
  const box = el("card"); box.replaceChildren();
  const open = s.view === "building"; box.hidden = !open; if (!open) return;
  const kind = LAYOUT[s.looking], info = INFO[kind], officer = OFFICERS.find((o) => o.post.cell === s.looking);
  box.append(h("p", { class: "eyebrow" }, `Subplot ${s.looking + 1}${kind === "headquarters" ? ` · level ${s.hq}, ${HQ[s.hq].toLowerCase()}` : ""}`), h("h2", {}, info.name), h("p", { class: "line" }, info.line));
  if (!info.real) box.append(h("p", { class: "tag" }, "Concept: the game has no such building yet"));
  if (kind === "headquarters") box.append(h("div", { class: "row", role: "group", "aria-label": "Headquarters level" }, ...([1, 2, 3] as const).map((n) => h("button", { "aria-pressed": s.hq === n, "data-hq": n, onclick: () => { s.setHeadquarters(n); card(); } }, `Level ${n}`))));
  if (officer) {
    const c = career(officer), duty = DUTIES[officer.post.duty], next = promotionOf({ rank: officer.rank, xp: c.xp, quals: officer.quals, courses: {} });
    box.append(h("div", { class: "officer" }, h("img", { src: portrait(officer.tier), alt: "", width: 64, height: 64 }), h("div", {}, h("strong", {}, `${c.r.short} ${officer.name}`), h("span", {}, `${duty.title} · overall ${c.overall}`), h("span", {}, c.spec ? c.spec.name : "No speciality yet")), h("div", { html: insignia(officer.rank) })));
    box.append(h("p", { class: "effect" }, `Would add ${gain(officer, officer.post.duty)}`));
    const others = OFFICERS.filter((o) => o.id !== officer.id && o.rank >= duty.minRank).map((o) => h("li", {}, `${rankOf(o.rank).short} ${o.name}: ${gain(o, officer.post.duty)}`));
    const more = h("details", {}, h("summary", {}, "Compare and promote")); 
    more.append(h("p", {}, `This post asks for ${ATTRIBUTE_INFO[duty.primary].name} ${c.ratings[duty.primary]} and ${ATTRIBUTE_INFO[duty.secondary].name} ${c.ratings[duty.secondary]}.`), others.length ? h("ul", {}, ...others) : h("p", {}, "No other officer has the rank for this post."));
    if (next.next) more.append(h("p", {}, `Next rank: ${next.next.name}. Needs ${next.requirements.map((q) => `${q.label.toLowerCase()} ${q.need}`).join(", ")}.`), h("button", { "data-promote": "", onclick: () => { officer.rank += 1; const was = (box.querySelector("details") as HTMLDetailsElement).open; card(); (box.querySelector("details") as HTMLDetailsElement).open = was; } }, `Preview as ${next.next.name}`));
    box.append(more);
  } else box.append(h("p", { class: "effect" }, "No officer is posted here."));
}
function controls() {
  const path = el("path"); path.replaceChildren(...VIEWS.map(([v, name]) => h("button", { "data-view": v, "aria-pressed": s.view === v, onclick: () => s.go(v) }, name)));
  el("places").replaceChildren(...LAYOUT.map((k, i) => h("button", { "data-cell": i, "aria-pressed": s.view === "building" && s.looking === i, onclick: () => s.go("building", i) }, INFO[k].name)));
  document.body.classList.toggle("near", s.view === "building"); el("back").hidden = s.view !== "building"; el("places").hidden = s.view === "orbit" || s.view === "region"; card();
}
const query = new URLSearchParams(location.search);
async function start() {
  const quality = (query.get("quality") as Quality) ?? (matchMedia("(max-width: 700px)").matches ? "low" : "balanced");
  s = await showcase(el<HTMLCanvasElement>("view"), { planet: packed ?? "/textures/planets/ascendancy/planet_albedo_light.webp", quality, settlements: Number(query.get("settlements") ?? 7) });
  (window as unknown as { arch: Showcase }).arch = s;
  el("wait").remove();
  s.onView(controls); controls();
  el("back").addEventListener("click", () => s.go("settlement"));
  el("hours").append(...(["day", "dusk", "night"] as Hour[]).map((x) => h("button", { "data-hour": x, "aria-pressed": x === "dusk", onclick: (ev: Event) => { s.setHour(x); for (const b of el("hours").children) b.setAttribute("aria-pressed", String(b === ev.currentTarget)); } }, x[0].toUpperCase() + x.slice(1))));
  el("colours").append(...COLOURS.map(([name, c]) => h("button", { class: "dot", style: `--c:${c}`, title: name, "aria-label": `Paint: ${name}`, onclick: () => s.setFaction(c) })));
  el("quality").append(...(["low", "balanced", "high"] as Quality[]).map((q) => h("button", { "data-quality": q, "aria-pressed": q === quality, onclick: () => { query.set("quality", q); location.search = query.toString(); } }, q[0].toUpperCase() + q.slice(1))));
  el("officers").append(...OFFICERS.map((o) => h("button", { "data-officer": o.id, title: `${rankOf(o.rank).name} ${o.name}`, onclick: () => s.go("building", o.post.cell) }, h("img", { src: portrait(o.tier), alt: `${rankOf(o.rank).short} ${o.name}`, width: 40, height: 40 }))));
  el("hide").addEventListener("click", () => { const off = document.body.classList.toggle("bare"); el("hide").textContent = off ? "Show controls" : "Hide controls"; });
  addEventListener("keydown", (e) => { if (e.key === "Escape") s.go(s.view === "building" ? "settlement" : s.view === "settlement" ? "territory" : s.view === "territory" ? "region" : "orbit"); if (e.key === "h") el("hide").click(); });
  const first = query.get("view") as View | null;
  if (first) s.go(first, Number(query.get("cell") ?? 4), true); else setTimeout(() => s.go("settlement"), 900);
}
start().catch((e) => { el("wait").textContent = `This browser could not start the 3D view: ${e instanceof Error ? e.message : "unknown reason"}`; console.error(e); });
