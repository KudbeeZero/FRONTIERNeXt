import { describe, expect, it } from "vitest";
import { SHADOW_API, rat } from "@shared/continuumShadow";
import { createShadowClient, readView } from "./client";
import { testView } from "./testFixture";

const answer = (status: number, body: unknown) => createShadowClient(async () => new Response(JSON.stringify(body), { status }));

describe("reading the shadow server", () => {
  it("accepts a well-formed view", () => expect(readView(testView())).not.toBeNull());
  it("404 is off, 409 is the game's refusal, anything else is an error", async () => {
    expect((await answer(404, {}).view()).kind).toBe("off");
    expect(await answer(409, { error: "Not enough iron" }).act({ kind: "collect" })).toEqual({ kind: "refused", message: "Not enough iron" });
    expect((await answer(500, {}).view()).kind).toBe("error");
    expect((await createShadowClient(async () => { throw new Error("down"); }).view()).kind).toBe("error");
    expect((await answer(200, { schema: "x" }).view()).kind).toBe("error");
  });
  it.each<[string, (v: any) => void]>([
    ["a row that calls a difference equal", (v) => { v.stored[0].continuum = { num: "121", den: "1", text: "121" }; }],
    ["a missing value called equal", (v) => { v.stored[0].continuum = null; }],
    ["a ledger that does not balance but says it holds", (v) => { v.ledger[0].produced = { num: "1", den: "1", text: "1" }; }],
    ["an overall verdict better than its rows", (v) => { v.stored[1].continuum = { num: "99", den: "1", text: "99" }; v.stored[1].verdict = "different"; v.verdict = "equal"; }],
    ["an interval row that calls a difference equal", (v) => { v.steps[1].interval.gained[0].verdict = "equal"; }],
    ["a step verdict better than its rows", (v) => { v.steps[1].verdict = "equal"; }],
    ["a rounding allowance on collected units", (v) => { v.collected[0].roundingBound = { num: "1", den: "1000000000", text: "0" }; }],
    ["an allowance too large to be rounding", (v) => { v.stored[0].continuum = { num: "121", den: "1", text: "121" }; v.stored[0].roundingBound = { num: "2", den: "1", text: "2" }; v.stored[0].verdict = "rounding"; v.verdict = "rounding"; }],
    ["a value that is not a fraction", (v) => { v.stored[0].frontier.num = "1.5"; }],
  ])("rejects %s", (_n, edit) => {
    const v = structuredClone(testView());
    edit(v);
    expect(readView(v)).toBeNull();
  });
  it("keeps a real difference", () => expect(readView(testView({}, rat(121n)))?.verdict).toBe("different"));
  it("sends only the player's action to the contract's paths", async () => {
    const sent: [string, string | undefined, unknown][] = [];
    const c = createShadowClient(async (path, init) => { sent.push([path, init?.method, init?.body]); return new Response(JSON.stringify(testView()), { status: 200 }); });
    await c.view(); await c.act({ kind: "wait", ms: 3_600_000 }); await c.reset("hub"); await c.restartEngine();
    expect(sent).toEqual([
      [SHADOW_API.view, "GET", undefined],
      [SHADOW_API.act, "POST", '{"action":{"kind":"wait","ms":3600000}}'],
      [SHADOW_API.reset, "POST", '{"scenario":"hub"}'],
      [SHADOW_API.restartEngine, "POST", "{}"],
    ]);
  });
});
