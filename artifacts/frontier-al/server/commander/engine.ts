/**
 * The rule-based commander. Every sentence it says is built from the context it
 * is given; when it has no data it says so. It offers actions, never runs them.
 */
import {
  BUILDING_INFO,
  BUILDING_TYPES,
  TERRITORY_RESOURCES,
  buildBlocker,
  buildSeconds,
  costOf,
  describeCost,
  missingFor,
  ratesPerMinute,
  type BuildingType,
  type TerritoryView,
} from "@shared/territory";
import {
  FOCUSES,
  personaFor,
  type CommanderAction,
  type CommanderContext,
  type CommanderProvider,
  type CommanderReply,
  type Focus,
} from "@shared/commander";

/** Plots closer than this (degrees of arc) count as neighbours. */
export const NEIGHBOR_DEGREES = 4;

const num = (n: number) => (n >= 10 ? Math.round(n).toString() : (Math.round(n * 10) / 10).toString());

const ALIASES: Record<BuildingType, RegExp> = {
  headquarters: /\b(headquarters?|hq|command)\b/,
  mine: /\bmines?\b/,
  farm: /\bfarms?\b/,
  power_plant: /\b(power( ?plant)?|plant|generator|energy)\b/,
  warehouse: /\b(warehouse|storage|depot)\b/,
  research_facility: /\b(research( facility| lab)?|lab)\b/,
};

export type Intent =
  | "help" | "brief" | "next" | "resources" | "scan" | "build" | "collect"
  | "threats" | "attack" | "claim" | "goto" | "spend" | "history" | "why" | "focus" | "unknown";

export interface Parsed {
  intent: Intent;
  building?: BuildingType;
  plotId?: number;
  focus?: Focus;
}

export function parseCommand(input: string): Parsed {
  const t = input.trim().toLowerCase().replace(/\s+/g, " ");
  const plotMatch = t.match(/(?:plot|#)\s*#?(\d{1,5})\b/) ?? t.match(/^(?:scan|goto|show|locate)\s+(\d{1,5})$/);
  const plotId = plotMatch ? Number(plotMatch[1]) : undefined;
  const building = BUILDING_TYPES.find((b) => ALIASES[b].test(t));
  const has = (re: RegExp) => re.test(t);

  if (!t) return { intent: "unknown" };
  if (has(/^(help|\?|commands?)$/) || has(/what can (you|i) (do|say|ask)/)) return { intent: "help" };
  if (has(/\b(transfer|send|sell|pay|buy|purchase|spend|mint)\b/)) return { intent: "spend", plotId };
  if (has(/\bfocus\b/)) {
    const named = has(/\b(production|economy)\b/) ? "production" : FOCUSES.find((f) => t.includes(f));
    return { intent: "focus", focus: named };
  }
  if (has(/\b(history|recent|activity|event log)\b/)) return { intent: "history" };
  // An order ("attack NEXUS-7") as opposed to a question about attacks.
  const ordered = has(/^(please )?attack\b(?! (report|status|log))/);
  if ((ordered || has(/\b(declare war|invade|raid|strike|attack (plot|#)|launch)\b/)) && !has(/\b(am i|under|incoming|who)\b/)) {
    return { intent: "attack", plotId };
  }
  if (has(/\b(threats?|enem(y|ies)|danger|hostiles?|under attack|attacks?|attacked|attacking|safe|neighbou?rs?|rivals?)\b/)) {
    return { intent: "threats" };
  }
  if (has(/\b(claim|starter)\b/)) return { intent: "claim", plotId };
  if (has(/^why\b|\b(explain|reason(ing)?)\b/)) return { intent: "why", plotId };
  if (building && has(/\b(build|construct|upgrade|make|add|place|level up|improve)\b/)) return { intent: "build", building, plotId };
  if (has(/\b(collect|harvest|gather|empty)\b/)) return { intent: "collect", plotId };
  if (has(/\b(brief(ing)?|status|report|sit ?rep|summary|what happened|while i was (away|gone)|update me)\b/)) return { intent: "brief" };
  if (has(/\b(next|what should|advi[cs]e|recommend|help me|what now|priority|suggest)\b/)) return { intent: "next" };
  if (has(/\b(resources?|inventory|stock|iron|fuel|crystal|food|how much|production|income|economy|producing)\b/)) {
    return { intent: "resources" };
  }
  if (has(/\b(scan|analy[sz]e|terrain|land|inspect|this plot|is this)\b/)) return { intent: "scan", plotId };
  if (has(/^(goto|go to|show|locate|fly to|find)\b/)) return { intent: "goto", plotId };
  if (building) return { intent: "build", building, plotId };
  return { intent: "unknown" };
}

/** The territory a command is about: the named one, else the selected one, else the most pressing. */
function focusTerritory(ctx: CommanderContext, plotId?: number): TerritoryView | null {
  const all = ctx.overview.territories;
  if (plotId !== undefined) return all.find((t) => t.plotId === plotId) ?? null;
  const selected = all.find((t) => t.parcelId === ctx.selected?.parcelId);
  if (selected) return selected;
  return all.find((t) => t.advice.code === "build") ?? all.find((t) => t.advice.code === "collect") ?? all[0] ?? null;
}

function buildAction(view: TerritoryView, building: BuildingType): CommanderAction {
  const level = (view.base.buildings[building] ?? 0) + 1;
  const verb = level === 1 ? "Build" : `Upgrade to L${level}:`;
  return {
    kind: "build", parcelId: view.parcelId, building, level,
    label: `${verb} ${BUILDING_INFO[building].name} #${view.plotId} (${describeCost(costOf(building, level))})`,
  };
}

function claimAction(ctx: CommanderContext): CommanderAction | null {
  if (!ctx.overview.starterAvailable) return null;
  const s = ctx.selected;
  const useSelected = !!s && s.owner === "unclaimed" && s.priceAlgo !== null && s.terrain.biome !== "water";
  return {
    kind: "claim_starter",
    parcelId: useSelected ? s!.parcelId : null,
    label: useSelected ? `Claim plot #${s!.plotId} as free starter` : "Claim a free starter plot (best available)",
  };
}

function adviceFor(ctx: CommanderContext, view: TerritoryView | null): { lines: string[]; actions: CommanderAction[] } {
  if (!view) {
    const claim = claimAction(ctx);
    return claim
      ? { lines: ["You hold no territory yet. Your first plot is free."], actions: [claim] }
      : { lines: ["You hold no territory. Select an unclaimed plot on the map to buy one."], actions: [] };
  }
  const a = view.advice;
  const actions: CommanderAction[] = [];
  if (a.code === "build" && a.building) actions.push(buildAction(view, a.building));
  if (a.code === "collect") actions.push({ kind: "collect", parcelId: view.parcelId, label: `Collect from plot #${view.plotId}` });
  actions.push({ kind: "open_base", parcelId: view.parcelId, label: `Manage plot #${view.plotId}` });
  return { lines: [`Plot #${view.plotId}: ${a.title}.`, a.detail], actions };
}

const storedLine = (view: TerritoryView) => {
  const parts = TERRITORY_RESOURCES.filter((r) => Math.floor(view.base.stock[r]) > 0).map(
    (r) => `${Math.floor(view.base.stock[r])} ${r}`,
  );
  return parts.length ? parts.join(", ") : "nothing yet";
};

const rateLine = (view: TerritoryView) => {
  const parts = TERRITORY_RESOURCES.filter((r) => view.rates[r] > 0).map((r) => `${num(view.rates[r])} ${r}`);
  return parts.length ? `${parts.join(", ")} per min` : "no production";
};

const minutesUntil = (ms: number) => (ms <= 60_000 ? `${Math.max(0, Math.ceil(ms / 1000))}s` : `${Math.ceil(ms / 60_000)} min`);

/** The buildings each focus grows. */
const FOCUS_BUILDINGS: Record<Exclude<Focus, "balanced">, BuildingType[]> = {
  production: ["mine", "farm", "power_plant"],
  storage: ["warehouse", "headquarters"],
  research: ["research_facility", "headquarters"],
};

/** One affordable, unblocked build toward the chosen focus, cheapest first. */
function focusSuggestion(ctx: CommanderContext, view: TerritoryView, already: CommanderAction[]) {
  if (ctx.focus === "balanced" || view.base.construction) return null;
  const options = FOCUS_BUILDINGS[ctx.focus]
    .filter((b) => !buildBlocker(view.base, b))
    .map((b) => ({ b, cost: costOf(b, (view.base.buildings[b] ?? 0) + 1) }))
    .filter(({ b, cost }) => !Object.keys(missingFor(cost, ctx.overview.inventory)).length
      && !already.some((a) => a.kind === "build" && a.building === b))
    .sort((x, y) => Object.values(x.cost).reduce((n, v) => n + v, 0) - Object.values(y.cost).reduce((n, v) => n + v, 0));
  if (!options.length) return null;
  return {
    line: `Toward your ${ctx.focus} focus: a ${BUILDING_INFO[options[0].b].name} is affordable on #${view.plotId}.`,
    action: buildAction(view, options[0].b),
  };
}

function nextLines(ctx: CommanderContext, view: TerritoryView | null) {
  const advice = adviceFor(ctx, view);
  const extra = view && focusSuggestion(ctx, view, advice.actions);
  return extra ? { lines: [...advice.lines, extra.line], actions: [...advice.actions, extra.action] } : advice;
}

function whyLines(ctx: CommanderContext, view: TerritoryView | null): { lines: string[]; actions: CommanderAction[] } {
  if (!view) return adviceFor(ctx, null);
  const a = view.advice;
  const lines = [`Recommendation for #${view.plotId}: ${a.title}. ${a.detail}`];
  if (a.code === "build" && a.building) {
    const level = (view.base.buildings[a.building] ?? 0) + 1;
    const cost = costOf(a.building, level);
    const held = (Object.keys(cost) as (keyof typeof cost)[]).map((r) => `${ctx.overview.inventory[r as "iron"]} ${r}`);
    lines.push(`${BUILDING_INFO[a.building].name} level ${level} costs ${describeCost(cost)} and takes ${buildSeconds(a.building, level)}s. You hold ${held.join(", ")}.`);
    const after = { ...view, rates: ratesPerMinute({ ...view.base.buildings, [a.building]: level }, view.terrain) };
    lines.push(`Production now: ${rateLine(view)}. With it: ${rateLine(after)}.`);
  } else {
    lines.push(`Waiting to collect: ${storedLine(view)}. Power ${view.power.supply}/${view.power.demand}.`);
  }
  lines.push("These are fixed game rules applied to your numbers, not a prediction.");
  return { lines, actions: adviceFor(ctx, view).actions };
}

const ago = (ms: number) => (ms < 3_600_000 ? `${Math.max(1, Math.round(ms / 60_000))} min` : ms < 86_400_000 ? `${Math.round(ms / 3_600_000)} h` : `${Math.round(ms / 86_400_000)} d`);
const eventLine = (ctx: CommanderContext, e: { ts: number; text: string }) => `${ago(ctx.now - e.ts)} ago: ${e.text}`;

export function threatStatus(ctx: Pick<CommanderContext, "battles" | "neighbors" | "overview">): "clear" | "contact" | "under_attack" {
  if (ctx.battles.some((b) => b.role === "defender" && b.won === null) || ctx.overview.territories.some((t) => t.underAttack)) {
    return "under_attack";
  }
  return ctx.neighbors.length ? "contact" : "clear";
}

function threatLines(ctx: CommanderContext): { lines: string[]; actions: CommanderAction[] } {
  const lines: string[] = [];
  const actions: CommanderAction[] = [];
  if (!ctx.overview.territories.length) return { lines: ["You hold no territory, so there is nothing to threaten."], actions };

  const incoming = ctx.battles.filter((b) => b.role === "defender" && b.won === null);
  for (const b of incoming) {
    lines.push(`UNDER ATTACK: ${b.opponent} on plot #${b.plotId ?? "?"}, resolves in ${minutesUntil(b.resolveTs - ctx.now)}.`);
    actions.push({ kind: "focus", parcelId: b.parcelId, label: `Show plot #${b.plotId ?? "?"}` });
  }
  const persona = personaFor(ctx.faction);
  if (incoming.length) lines.unshift(persona.alarm);
  else lines.push("No attacks are in progress against you.", persona.allClear);

  if (ctx.neighbors.length) {
    const byOwner = new Map<string, number>();
    for (const n of ctx.neighbors) byOwner.set(n.ownerName, (byOwner.get(n.ownerName) ?? 0) + 1);
    const summary = Array.from(byOwner).sort((a, b) => b[1] - a[1]).map(([name, n]) => `${name} ${n}`).join(", ");
    lines.push(`Other holdings within ${NEIGHBOR_DEGREES}°: ${summary}.`);
    const nearest = [...ctx.neighbors].sort((a, b) => a.degrees - b.degrees)[0];
    lines.push(`Nearest: plot #${nearest.plotId} (${nearest.ownerName}), ${num(nearest.degrees)}° from your #${nearest.nearPlotId}.`);
    actions.push({ kind: "focus", parcelId: nearest.parcelId, label: `Show plot #${nearest.plotId}` });
  } else {
    lines.push(`No one else holds land within ${NEIGHBOR_DEGREES}° of yours.`);
  }
  lines.push("This reports current positions and battles only; I cannot know anyone's intentions.");
  return { lines, actions };
}

function scanLines(ctx: CommanderContext, plotId?: number): { lines: string[]; actions: CommanderAction[] } {
  const s = ctx.selected;
  if (!s || (plotId !== undefined && s.plotId !== plotId)) {
    return { lines: [plotId ? `I have no scan of plot #${plotId}. Select it on the map.` : "Select a plot on the map and I will analyse it."], actions: [] };
  }
  const t = s.terrain;
  const owner = s.owner === "you" ? "yours" : s.owner === "unclaimed" ? "unclaimed" : `held by ${s.ownerName}`;
  const projected = ratesPerMinute({ headquarters: 1, mine: 1, farm: 1, power_plant: 1 }, t);
  const lines = [
    `Plot #${s.plotId}: ${t.biome}, ${owner}. Richness ${t.richness}/100, defense ${s.defenseLevel}, influence ${s.influence}.`,
    `Terrain: ore ×${t.ore}, fuel ×${t.fuel}, crystal ×${t.crystal}, fertility ×${t.fertility}.`,
    `By game rules, level-1 buildings here would make ${num(projected.iron)} iron, ${num(projected.fuel)} fuel, ${num(projected.food)} food per min.`,
  ];
  const actions: CommanderAction[] = [];
  if (s.owner === "you") actions.push({ kind: "open_base", parcelId: s.parcelId, label: `Manage plot #${s.plotId}` });
  if (s.owner === "unclaimed") {
    const claim = claimAction(ctx);
    if (claim) actions.push(claim);
    else if (s.priceAlgo !== null) {
      lines.push(`For sale at ${s.priceAlgo} ALGO. Use the purchase button on the plot card; I do not spend for you.`);
    }
  }
  if (s.owner === "other") actions.push({ kind: "plan_attack", parcelId: s.parcelId, label: `Open battle planner for #${s.plotId}` });
  return { lines, actions };
}

function briefingLines(ctx: CommanderContext): { lines: string[]; actions: CommanderAction[] } {
  const lines: string[] = [];
  if (ctx.awayMs !== null && ctx.awayMs > 60_000) lines.push(`You were away ${minutesUntil(ctx.awayMs)}.`);
  for (const done of ctx.completed) lines.push(`Construction finished: ${done}.`);
  const since = ctx.awayMs === null ? null : ctx.now - ctx.awayMs;
  if (since !== null) {
    for (const b of ctx.battles.filter((x) => x.won !== null && x.resolveTs > since)) {
      const result = b.won ? "you won" : "you lost";
      lines.push(`${b.role === "defender" ? "Defense" : "Attack"} on plot #${b.plotId ?? "?"} against ${b.opponent}: ${result}.`);
    }
  }
  const views = ctx.overview.territories;
  if (views.length) {
    lines.push(`Holding ${views.length} territor${views.length === 1 ? "y" : "ies"}.`);
    for (const v of views.slice(0, 3)) lines.push(`#${v.plotId}: ${rateLine(v)}; waiting to collect: ${storedLine(v)}.`);
    if (views.length > 3) lines.push(`…and ${views.length - 3} more.`);
  }
  if (since !== null) {
    for (const e of ctx.events.filter((x) => x.ts > since).slice(0, 3)) lines.push(`Recorded: ${eventLine(ctx, e)}`);
  }
  const advice = nextLines(ctx, focusTerritory(ctx));
  lines.push(...advice.lines);
  const actions = advice.actions;
  if (threatStatus(ctx) === "under_attack") actions.unshift({ kind: "ask", text: "threats", label: "Threat report" });
  return { lines, actions };
}

export function respond(ctx: CommanderContext, input: string): CommanderReply {
  const persona = personaFor(ctx.faction);
  const p = parseCommand(input);
  const reply = (lines: string[], actions: CommanderAction[] = []): CommanderReply => ({ intent: p.intent, lines, actions });
  const prefixed = (r: { lines: string[]; actions: CommanderAction[] }) => reply([persona.ack, ...r.lines], r.actions);

  switch (p.intent) {
    case "help":
      return reply(
        [
          "Commands: brief · next · why · history · resources · scan · threats · collect · build <mine|farm|power|warehouse|research|hq> · focus <production|storage|research|balanced> · claim · goto #<plot>.",
          "I follow fixed rules. I remember this log and your settings; I learn nothing on my own.",
          "Plain questions work too. I only offer actions; nothing happens until you press the button.",
        ],
        [
          { kind: "ask", text: "next", label: "What next?" },
          { kind: "ask", text: "brief", label: "Briefing" },
          { kind: "ask", text: "threats", label: "Threats" },
        ],
      );
    case "brief":
      return prefixed(briefingLines(ctx));
    case "next":
      return prefixed(nextLines(ctx, focusTerritory(ctx, p.plotId)));
    case "why":
      return prefixed(whyLines(ctx, focusTerritory(ctx, p.plotId)));
    case "history":
      return prefixed({
        lines: ctx.events.length
          ? ["From the game record:", ...ctx.events.slice(0, 8).map((e) => eventLine(ctx, e))]
          : ["No recorded events yet."],
        actions: [],
      });
    case "focus": {
      if (!p.focus) {
        return reply(
          [`Your focus is ${ctx.focus}. Choose one below; it only changes what I suggest.`],
          FOCUSES.map((f) => ({ kind: "set_focus", focus: f, label: `Set focus: ${f}` })),
        );
      }
      return reply([`Press to make ${p.focus} your focus. It only changes what I suggest.`], [{ kind: "set_focus", focus: p.focus, label: `Set focus: ${p.focus}` }]);
    }
    case "resources": {
      const inv = ctx.overview.inventory;
      const lines = [`In your vault: ${TERRITORY_RESOURCES.map((r) => `${inv[r]} ${r}`).join(", ")}.`];
      const actions: CommanderAction[] = [];
      for (const v of ctx.overview.territories.slice(0, 4)) {
        lines.push(`#${v.plotId}: ${rateLine(v)}; uncollected ${storedLine(v)}; power ${v.power.supply}/${v.power.demand}.`);
        if (TERRITORY_RESOURCES.some((r) => v.base.stock[r] >= 1)) {
          actions.push({ kind: "collect", parcelId: v.parcelId, label: `Collect from plot #${v.plotId}` });
        }
      }
      if (!ctx.overview.territories.length) lines.push("You have no territory producing anything.");
      return prefixed({ lines, actions });
    }
    case "scan":
      return prefixed(scanLines(ctx, p.plotId));
    case "threats":
      return prefixed(threatLines(ctx));
    case "collect": {
      const views = ctx.overview.territories.filter((v) => TERRITORY_RESOURCES.some((r) => v.base.stock[r] >= 1));
      if (!views.length) return reply(["Nothing is waiting to be collected."]);
      return reply(
        [`Ready on ${views.length} territor${views.length === 1 ? "y" : "ies"}. Confirm below.`],
        views.slice(0, 4).map((v) => ({ kind: "collect", parcelId: v.parcelId, label: `Collect from plot #${v.plotId} (${storedLine(v)})` })),
      );
    }
    case "build": {
      const view = focusTerritory(ctx, p.plotId);
      if (!view) return prefixed(adviceFor(ctx, null));
      const building = p.building!;
      const name = BUILDING_INFO[building].name;
      const blocker = buildBlocker(view.base, building);
      if (blocker) return reply([`Cannot start a ${name} on plot #${view.plotId}: ${blocker}.`], [{ kind: "open_base", parcelId: view.parcelId, label: `Manage plot #${view.plotId}` }]);
      const level = (view.base.buildings[building] ?? 0) + 1;
      const missing = missingFor(costOf(building, level), ctx.overview.inventory);
      if (Object.keys(missing).length) {
        return reply(
          [`${name} level ${level} costs ${describeCost(costOf(building, level))}. You are short ${describeCost(missing)}.`],
          [{ kind: "open_base", parcelId: view.parcelId, label: `Manage plot #${view.plotId}` }],
        );
      }
      return reply([`Ready to start a level ${level} ${name} on plot #${view.plotId}. Confirm to spend the resources.`], [buildAction(view, building)]);
    }
    case "claim": {
      const claim = claimAction(ctx);
      return claim
        ? reply(["Your first plot is free. It is recorded in the game only; no NFT is minted for a starter."], [claim])
        : reply(["You have no free claim available. Select an unclaimed plot to buy one."]);
    }
    case "attack": {
      const target = ctx.selected && ctx.selected.owner === "other" && (p.plotId === undefined || p.plotId === ctx.selected.plotId) ? ctx.selected : null;
      return target
        ? reply(["I will not launch an attack for you. Review it in the battle planner."], [{ kind: "plan_attack", parcelId: target.parcelId, label: `Open battle planner for #${target.plotId}` }])
        : reply(["I will not launch an attack for you. Select the target on the map, then ask again to open the planner."]);
    }
    case "spend":
      return reply(["I do not move money or NFTs. Use the purchase or claim buttons on the plot card, where you confirm it yourself."]);
    case "goto": {
      const view = p.plotId === undefined ? focusTerritory(ctx) : ctx.overview.territories.find((v) => v.plotId === p.plotId);
      if (view) return reply([`Plot #${view.plotId} is yours.`], [{ kind: "focus", parcelId: view.parcelId, label: `Fly to #${view.plotId}` }]);
      const n = ctx.neighbors.find((x) => x.plotId === p.plotId);
      return n
        ? reply([`Plot #${n.plotId} is held by ${n.ownerName}.`], [{ kind: "focus", parcelId: n.parcelId, label: `Fly to #${n.plotId}` }])
        : reply(["I can fly you to your own plots and their neighbours. Select any other plot on the map."]);
    }
    default:
      return reply(["I did not understand that. Type help to see what I can do."], [{ kind: "ask", text: "help", label: "Help" }]);
  }
}

export function briefing(ctx: CommanderContext): CommanderReply {
  const persona = personaFor(ctx.faction);
  const r = briefingLines(ctx);
  return { intent: "brief", lines: [persona.greeting, ...r.lines], actions: r.actions };
}

export const ruleProvider: CommanderProvider = { id: "rules", respond, briefing };

/** Written to the terminal after a free starter claim, so the briefing's claim button is no longer the latest offer. */
export function starterClaimedReply(plot: { parcelId: string; plotId: number }): CommanderReply {
  return {
    intent: "claim",
    lines: [`Plot #${plot.plotId} is yours. Build a mine and a headquarters there to start production.`],
    actions: [
      { kind: "open_base", parcelId: plot.parcelId, label: `Manage plot #${plot.plotId}` },
      { kind: "focus", parcelId: plot.parcelId, label: `Fly to #${plot.plotId}` },
    ],
  };
}
