/** The replay page. It holds finished, already filtered battles and a clock; it knows no server address and cannot change anything. */
import { currentScene, openReplay, SPEEDS, steer, type Basis, type ReplayClock, type ReplayOrder, type ReplayRole } from "@shared/battleReplay";
import { showcase, type Quality, type Showcase } from "../architecture-lab/showcase";
import battles from "./battles.json";
import { replayStage } from "./stage";
import { reading, stageAt, type View } from "./staging";

interface Battle { id: string; title: string; views: Record<ReplayRole, View> }
const LIST = battles as unknown as Battle[];
const BASIS: Record<Basis, [string, string]> = { launch: ["Recorded at launch", "fact"], settled: ["Recorded at the end", "fact"], recorded: ["Recorded meanwhile", "fact"], rules: ["Worked out by the rules", "derived"] };
const WHO: Record<ReplayRole, string> = { attacker: "Attacker", defender: "Defender", spectator: "Spectator" };
const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const h = (tag: string, props: Record<string, unknown> = {}, ...kids: (Node | string)[]) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(props)) if (k.startsWith("on")) e.addEventListener(k.slice(2), v as EventListener); else e.setAttribute(k, String(v)); e.append(...kids); return e; };
const num = (x: number) => String(Math.round(x * 10) / 10), clockText = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}`;

let battle = LIST[0], role: ReplayRole = "attacker", view = battle.views.attacker, clock: ReplayClock = openReplay(view.events), shown = -2, reached: boolean | null = null;
const order = (o: ReplayOrder) => { clock = steer(clock, o); paint(); };
function open(b: Battle, r: ReplayRole) { battle = b; role = r; view = b.views[r]; clock = openReplay(view.events); shown = -2; reached = null; lists(); paint(); }

function lists() {
  el("battles").replaceChildren(...LIST.map((b) => h("button", { "data-battle": b.id, "aria-pressed": b === battle, onclick: () => open(b, role) }, b.title)));
  el("roles").replaceChildren(...(Object.keys(WHO) as ReplayRole[]).map((r) => h("button", { "data-role": r, "aria-pressed": r === role, onclick: () => open(battle, r) }, WHO[r])));
  el("events").replaceChildren(...view.events.map((e) => h("li", {}, h("button", { "data-seq": e.seq, onclick: () => order({ do: "goto", seq: e.seq }) }, h("span", { class: "time" }, clockText(e.at)), h("span", { class: "text" }, h("span", { class: "words" }, e.text), h("small", { class: BASIS[e.basis][1] }, BASIS[e.basis][0], e.power ? ` · strength ${num(e.power)}` : ""))))));
  el("ticks").replaceChildren(...clock.scenes.filter((_s, i) => !["spoils", "influence"].includes(view.events[i].kind)).map((s, i) => h("i", { style: `left:${(s.at / clock.end) * 100}%`, class: ["chance", "outcome"].includes(view.events[i].kind) ? "key" : "" })));
  }
/** Nothing about the result is on screen before the replay gets there. */
function facts(told: boolean) {
  const r = reading(view), other = LIST.filter((b) => b !== battle), won = view.outcome === "attacker_wins";
  el("facts").replaceChildren(...(!told ? [h("p", { class: "none" }, "The result appears here when the replay reaches it.")] : [
    h("p", {}, `${won ? view.attacker.name : view.defender.name} ${won ? "wins the raid" : "holds the plot"}. The attack counts ${num(r.counted)} after fortune, the defence ${num(view.defender.power)}.`),
    h("p", { class: "derived" }, r.byFortune ? "Fortune decided this battle: with neutral fortune it would have ended the other way." : `Fortune did not decide it. Only ${r.needed! > 0 ? `a gain of ${num(r.needed!)}%` : `a loss of ${num(-r.needed!)}%`} would have turned the result; it drew ${view.chance > 0 ? "+" : ""}${view.chance}%, and never draws more than 10% either way.`),
    view.sent ? h("p", {}, `Sent: ${view.sent.troops} troops, ${view.sent.iron} iron, ${view.sent.fuel} fuel.${view.spoils && won ? ` Taken: ${view.spoils.iron} iron, ${view.spoils.fuel} fuel, ${view.spoils.crystal} crystal.` : ""}`) : h("p", { class: "none" }, "Forces, works and spoils are not shown to spectators."),
    h("p", { class: "none" }, "Losses, single shots and positions: not available. The engine never works them out."),
    h("label", {}, "Compare with ", h("select", { id: "other", onchange: () => compare() }, h("option", { value: "" }, "no other battle"), ...other.map((b) => h("option", { value: b.id }, b.title)))), h("div", { id: "table" })]));
}
function compare() {
  const b = LIST.find((x) => x.id === el<HTMLSelectElement>("other").value), box = el("table"); if (!b) { box.replaceChildren(); return; }
  const pair = [battle.views[role], b.views[role]], row = (name: string, f: (v: View) => string) => h("tr", {}, h("th", { scope: "row" }, name), ...pair.map((v) => h("td", {}, f(v))));
  box.replaceChildren(h("table", {}, h("tr", {}, h("td"), h("th", { scope: "col" }, battle.title), h("th", { scope: "col" }, b.title)), row("Attack", (v) => num(v.attacker.power)), row("Fortune", (v) => `${v.chance > 0 ? "+" : ""}${v.chance}%`), row("Defence", (v) => num(v.defender.power)), row("Margin", (v) => num(reading(v).margin)), row("Winner", (v) => (v.outcome === "attacker_wins" ? v.attacker.name : v.defender.name))));
}
function paint() {
  const s = currentScene(clock); el("play").textContent = clock.playing ? "Pause" : clock.at >= clock.end ? "Play again" : "Play"; el<HTMLInputElement>("time").value = String(Math.round((clock.at / clock.end) * 1000)); el("fill").style.width = `${(clock.at / clock.end) * 100}%`;
  el("time").setAttribute("aria-valuetext", s ? view.events[s.seq === undefined ? 0 : view.events.findIndex((e) => e.seq === s.seq)].text : "Start");
  for (const b of el("speeds").children) b.setAttribute("aria-pressed", String(Number((b as HTMLElement).dataset.speed) === clock.speed));
  el("staged").textContent = stageAt(view, clock).caption;
  const seq = s?.seq ?? -1; if (seq === shown) return; shown = seq; const e = view.events.find((x) => x.seq === seq);
  for (const b of el("events").querySelectorAll("button")) { const on = Number(b.dataset.seq) === seq; b.setAttribute("aria-current", String(on)); const x = view.events.find((v) => v.seq === Number(b.dataset.seq))!, later = x.seq > seq; b.classList.toggle("later", later); b.querySelector(".words")!.textContent = later && x.basis === "settled" ? "Decided at the end" : x.text; b.parentElement!.hidden = later && ["spoils", "influence"].includes(x.kind); b.querySelector("small")!.hidden = later && x.basis === "settled"; if (on) { const l = el("events"); l.scrollTop = Math.max(0, b.offsetTop - l.clientHeight / 2); } }
  el("now").textContent = e?.text ?? "";
  const told = seq >= view.events.find((x) => x.kind === "outcome")!.seq; if (told !== reached) { reached = told; facts(told); }
}
async function start() {
  const query = new URLSearchParams(location.search), phone = matchMedia("(max-width: 700px)").matches, packed = (window as unknown as { PLANET?: string }).PLANET;
  el("controls").append(h("button", { id: "restart", onclick: () => order({ do: "restart" }) }, "Restart"), h("button", { id: "previous", onclick: () => order({ do: "previous" }) }, "Step back"), h("button", { id: "play", class: "main", onclick: () => order({ do: clock.playing ? "pause" : "play" }) }, "Play"), h("button", { id: "next", onclick: () => order({ do: "next" }) }, "Step"), h("button", { id: "result", onclick: () => { order({ do: "goto", seq: view.events.find((e) => e.kind === "outcome")!.seq }); } }, "Go to the result"));
  el("speeds").append(...SPEEDS.map((x) => h("button", { "data-speed": x, onclick: () => order({ do: "speed", speed: x }) }, `${x}×`)));
  el("time").addEventListener("input", (e) => order({ do: "seek", at: (Number((e.target as HTMLInputElement).value) / 1000) * clock.end }));
  addEventListener("keydown", (e) => { if ((e.target as HTMLElement).matches("input,select,button")) return; const o = { " ": { do: clock.playing ? "pause" : "play" }, ArrowRight: { do: "next" }, ArrowLeft: { do: "previous" }, Home: { do: "restart" } }[e.key] as ReplayOrder | undefined; if (o) { e.preventDefault(); order(o); } });
  open(LIST.find((b) => b.id === query.get("battle")) ?? LIST[0], (query.get("role") as ReplayRole) ?? "attacker");
  try {
    const world: Showcase = await showcase(el<HTMLCanvasElement>("view"), { planet: packed ?? "/textures/planets/ascendancy/planet_albedo_light.webp", quality: (query.get("quality") as Quality) ?? (phone ? "low" : "balanced"), settlements: 3 });
    const stage = replayStage(world.scene, () => stageAt(view, clock)); let last = performance.now();
    world.go("territory", 4, true); world.onFrame(() => { const t = performance.now(), ms = Math.min(250, t - last); last = t; if (clock.playing) { clock = steer(clock, { do: "tick", ms }); paint(); } stage.draw(clock.at); });
    el("wait").remove();
  } catch (e) {
    // Without 3D the record is still all there; only the staging is missing.
    el("wait").textContent = "The staged scene cannot be shown here. The recorded battle is complete."; const t0 = { at: performance.now() }; setInterval(() => { const t = performance.now(); if (clock.playing) { clock = steer(clock, { do: "tick", ms: t - t0.at }); paint(); } t0.at = t; }, 60); console.error(e);
  }
  (window as unknown as Record<string, unknown>).replay = { order, get clock() { return clock; }, get view() { return view; }, open: (id: string, r: ReplayRole) => open(LIST.find((b) => b.id === id)!, r) };
}
void start();
