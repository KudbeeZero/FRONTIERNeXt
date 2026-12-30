import { describe, expect, it } from "vitest";
import { openReplay, steer } from "@shared/battleReplay";
import { demoBattles } from "../../../script/replayDemo";
import battles from "./battles.json";
import { reading, stageAt, type View } from "./staging";

const views = demoBattles().flatMap((b) => Object.values(b.views).map((v) => [`${b.id} as ${v.role}`, v as View] as const));
describe("the replay page", () => {
  it("shows battles that the present rules still settle the same way", () => expect(JSON.parse(JSON.stringify(demoBattles()))).toEqual(battles));
  it("covers a win, a held plot and one that only fortune decided", () => {
    const r = views.filter(([, v]) => v.role === "attacker").map(([, v]) => v);
    expect(new Set(r.map((v) => v.outcome)).size).toBe(2);
    expect(r.filter((v) => reading(v).byFortune).length).toBe(1);
  });
  it.each(views)("%s: the same moment gives the same picture, however one gets there", (_n, v) => {
    const c = openReplay(v.events), direct = steer(c, { do: "seek", at: c.end * 0.6 });
    let walked = steer(steer(c, { do: "speed", speed: 4 }), { do: "play" }); while (walked.at < c.end * 0.9) walked = steer(walked, { do: "tick", ms: 16 });
    expect(stageAt(v, steer(walked, { do: "seek", at: c.end * 0.6 }))).toEqual(stageAt(v, direct));
  });
  it.each(views)("%s: the staging never contradicts or gives away the result early", (_n, v) => {
    const c = openReplay(v.events), end = stageAt(v, steer(c, { do: "seek", at: c.end })), decided = c.scenes[v.events.findIndex((e) => e.kind === "outcome")].at;
    expect(end.broken).toBe(v.outcome === "attacker_wins"); expect(end.shield > 0).toBe(v.outcome !== "attacker_wins");
    for (let t = 0; t < decided; t += 200) { const s = stageAt(v, steer(c, { do: "seek", at: t })); expect(s.broken || s.fire > 0 || s.smoke > 0).toBe(false); }
  });
  it("gives a spectator nothing hidden, not even through the staging", () => {
    const seen = views.filter(([, v]) => v.role === "spectator").map(([, v]) => v);
    expect(JSON.stringify(battles.map((b) => b.views.spectator))).not.toMatch(/troops|"iron"|sent|spoils|works|seed|integrity|raised|repaired|collected|trained/);
    expect(new Set(seen.map((v) => stageAt(v, openReplay(v.events)).ships))).toEqual(new Set([5]));
  });
});
