import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { BattleEvent, DefenderOrders, NextAction, Readiness, StrikeOption } from "@shared/battlefront";
import { StageLabels } from "./BattleStage";
import { DebriefCard, DefenderOrdersView, NextMovesView, ReadinessNotice, StrikeList, Timeline } from "./Briefing";

const none = () => {};
const text = (node: React.ReactElement) => renderToStaticMarkup(node).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const button = (node: React.ReactElement, label: RegExp) => renderToStaticMarkup(node).match(/<button[^>]*>.*?<\/button>/g)?.find((b) => label.test(b)) ?? "";

describe("special strikes", () => {
  const strikes: StrikeOption[] = [
    { type: "emp_blast", name: "EMP Blast", costAscend: 40, effect: "Disables shields", defenceAfter: 2, readyAt: null, blockers: [] },
    { type: "orbital_strike", name: "Orbital Strike", costAscend: 120, effect: "Cuts defence", defenceAfter: 2, readyAt: null, blockers: ["insufficient_ascend"] },
  ];
  const list = <StrikeList strikes={strikes} defence={4} now={0} busy={false} onStrike={none} />;
  it("shows each cost and why one cannot be used", () => {
    expect(text(list)).toContain("40 ASCEND");
    expect(text(list)).toContain("not enough ASCEND");
    expect(button(list, /Orbital/)).toContain("disabled");
    expect(button(list, /EMP/)).not.toContain('disabled=""');
  });
});

describe("a strike that would not lower this plot's defence", () => {
  const strike: StrikeOption = { type: "emp_blast", name: "EMP Blast", costAscend: 25, effect: "Defence stays at 1", defenceAfter: 1, readyAt: null, blockers: [] };
  const effect = (s: StrikeOption) => renderToStaticMarkup(<StrikeList strikes={[s]} defence={1} now={0} busy={false} onStrike={none} />).match(/<p class="([^"]*)">Defence stays at 1</)?.[1] ?? "";
  it("says so in amber, and only then", () => {
    expect(effect(strike)).toContain("text-amber-300");
    expect(effect({ ...strike, defenceAfter: 0 })).not.toContain("text-amber-300");
  });
});

describe("why no attack can start", () => {
  const ready = { blockers: [], readyAt: null } as unknown as Readiness;
  it("is silent when ready, and names the blocker and when it ends otherwise", () => {
    expect(text(<ReadinessNotice readiness={ready} now={0} />)).toBe("");
    expect(text(<ReadinessNotice readiness={{ ...ready, blockers: ["attack_cooldown"], readyAt: 90_000 }} now={0} />)).toMatch(/cooling down.*1m 30s/);
  });
});

describe("the defender's orders", () => {
  const orders: DefenderOrders = {
    collect: { useful: true, atStake: { iron: 30, fuel: 2, crystal: 0 }, total: { iron: 101, fuel: 9, crystal: 0 } },
    influenceAtStake: 15,
    fortify: [
      { type: "turret", level: 0, cost: { iron: 80, fuel: 40 }, affordable: true, influenceDamageAfter: 14 },
      { type: "shield_gen", level: 3, cost: null, affordable: false, influenceDamageAfter: 15 },
    ],
    counter: null,
    counterBlockers: ["no_known_origin"],
    ifLost: { cooldownMs: 120_000, moraleMs: 300_000 },
  };
  const view = <DefenderOrdersView orders={orders} now={0} busy={false} onBuild={none} onCollect={none} onCounter={none} />;
  it("says nothing here changes who wins", () => {
    expect(text(view)).toContain("do not change who wins");
  });
  it("offers a build per fortification with its cost, and what is at stake", () => {
    expect(text(view)).toContain("80 iron · 40 fuel");
    expect(text(view)).toContain("30 iron, 2 fuel");
    expect(text(view)).toContain("2m 0s");
    expect(button(view, /Turret/)).not.toContain('disabled=""');
    expect(button(view, /Shield/)).toContain("disabled");
  });
  it("says why it cannot strike back, and never speaks of winning", () => {
    expect(text(view)).toContain("origin of this raid is not known");
    expect(text(view)).not.toMatch(/you (can|will) win|chance|odds/i);
  });
});

describe("what comes next", () => {
  const next: NextAction[] = [{ id: "raid_again", parcelId: "p", plotId: 7, readyAt: 60_000, blockers: ["commander_locked"] }];
  it("offers the server's moves with their blockers, and the way back", () => {
    const view = <NextMovesView next={next} now={0} busy={false} onBuild={none} onTarget={none} onPlanet={none} />;
    expect(text(view)).toContain("Raid plot #7 again");
    expect(text(view)).toContain("1m 0s");
    expect(text(view)).toContain("Back to the planet");
  });
});

describe("a move that is blocked", () => {
  const move = (blockers: Extract<NextAction, { blockers: unknown }>["blockers"]) => button(<NextMovesView next={[{ id: "raid_again", parcelId: "p", plotId: 7, readyAt: null, blockers } as NextAction]} now={0} busy={false} onBuild={none} onTarget={none} onPlanet={none} />, /Raid plot/);
  it("does not look like the thing to press", () => {
    expect(move(["commander_locked"])).toContain('data-blocked="true"');
    expect(move([])).not.toContain("data-blocked");
  });
});

describe("the live timeline", () => {
  const events: BattleEvent[] = [{ at: 61_000, kind: "built", by: "defender", text: "Bo built a turret" }];
  it("lists recorded events with their time into the battle", () => {
    expect(text(<Timeline events={events} startTs={1_000} />)).toContain("1m 0s Bo built a turret");
  });
  it("is quiet when nothing was recorded", () => {
    expect(text(<Timeline events={[]} startTs={0} />)).toContain("Nothing recorded yet");
  });
});

describe("a strike that lowers the defence", () => {
  it("shows the level before and after", () => {
    const strike: StrikeOption = { type: "emp_blast", name: "EMP Blast", costAscend: 40, effect: "Cuts defence", defenceAfter: 2, readyAt: null, blockers: [] };
    expect(text(<StrikeList strikes={[strike]} defence={4} now={0} busy={false} onStrike={none} />)).toContain("Defence 4 → 2");
  });
});

describe("the debrief at a glance", () => {
  const card = <DebriefCard title="Raid successful" won facts={[["Taken", "27 iron"], ["Influence damage", "15"]]} record={<p>randFactor=-3</p>}><button>Raid again</button></DebriefCard>;
  it("shows outcome, what was taken, damage and the next move, with the record closed", () => {
    for (const part of ["Raid successful", "27 iron", "15", "Raid again", "Full record"]) expect(text(card)).toContain(part);
    expect(text(card)).not.toContain("randFactor");
  });
});

describe("who is who on the stage", () => {
  it("tags the attacker, the defender and the viewer", () => {
    const side = (name: string, role: string) => ({ name, role, color: "#fff", power: 1 });
    const html = text(<StageLabels attacker={side("Alice", "Attacker · you")} defender={side("Bo", "Defender")} fortLevels={0} beat={null} outcome={null} />);
    expect(html).toContain("Attacker · you Alice");
    expect(html).toContain("Defender Bo");
  });
});
