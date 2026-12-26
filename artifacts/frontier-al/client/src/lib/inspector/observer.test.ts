import { describe, expect, it } from "vitest";
import { rat } from "@shared/continuumShadow";
import { observeRow } from "@shared/continuumObserve";
import { askAfter, createObserverClient, mergeEvents, readView } from "./observer";
import { observeEvent, observeView } from "./observeFixture";

const answer = (status: number, body: unknown = {}) => async () => new Response(JSON.stringify(body), { status });
const client = (status: number, body?: unknown) => createObserverClient(answer(status, body), () => "tok");

describe("the observer client", () => {
  it("tells off, signed out, not the player's, not watched, unavailable and ok apart", async () => {
    expect(await client(404).probe()).toBe("off");
    expect(await client(401).probe()).toBe("signed-out");
    expect(await client(200).probe()).toBe("on");
    for (const [status, kind] of [[401, "signed-out"], [403, "forbidden"], [404, "unwatched"], [500, "unavailable"]] as const) expect((await client(status).view("p1", 0)).kind).toBe(kind);
    expect((await createObserverClient(async () => { throw new Error("down"); }, () => null).view("p1", 0)).kind).toBe("unavailable");
    expect((await client(200, observeView()).view("p1", 0)).kind).toBe("ok");
  });
  it("sends the player's session with every request, only reads, and asks from where it left off", async () => {
    const asked: [string, RequestInit | undefined][] = [];
    let token: string | null = "t1";
    const c = createObserverClient(async (path, init) => { asked.push([path, init]); return answer(200, observeView())(); }, () => token);
    await c.probe(); token = null; await c.view("p 1", 4);
    expect((asked[0][1]?.headers as Record<string, string>).Authorization).toBe("Bearer t1");
    expect(asked[1][1]?.headers).not.toHaveProperty("Authorization");
    expect(asked.map((a) => a[1]?.method)).toEqual(["GET", "GET"]);
    expect(asked[1][0]).toBe("/api/dev/continuum/observe?parcelId=p%201&after=4");
  });
  it("asks again from the oldest pending event, and replaces what it holds by seq", () => {
    const e = (seq: number, verdict: "pending" | "equal" = "equal") => observeEvent({ seq, verdict, gained: [] });
    expect(askAfter([])).toBe(0);
    expect(askAfter([e(1), e(2)])).toBe(2);
    expect(askAfter([e(1), e(2, "pending"), e(3)])).toBe(1);
    const merged = mergeEvents([e(1), e(2, "pending")], [e(2), e(3)]);
    expect(merged.map((x) => [x.seq, x.verdict])).toEqual([[1, "equal"], [2, "equal"], [3, "equal"]]);
    expect(mergeEvents([], Array.from({ length: 250 }, (_, i) => e(i + 1)))).toHaveLength(200);
  });
  // An event's verdict is about the totals up to it; `gained` is only the step since the event before.
  it("keeps an event whose step differs from its own verdict, in both directions seen", () => {
    const unknown = observeRow("iron", rat(125n), null, rat(1n, 10n ** 9n), rat(0n));
    expect(readView(observeView({ events: [observeEvent({ gained: [unknown], verdict: "rounding" })] }))).not.toBeNull();
    const off = observeRow("iron", rat(130n), rat(120n), rat(1n, 10n ** 9n), rat(0n));
    expect(readView(observeView({ events: [observeEvent({ gained: [off], verdict: "equal" })] }))).not.toBeNull();
    expect(readView(observeView({ events: [observeEvent({ gained: [{ ...off, verdict: "equal" }], verdict: "equal" })] }))).toBeNull();
  });
  it("rejects an answer that claims better agreement than its numbers", () => {
    const good = observeView();
    expect(readView(good)).not.toBeNull();
    const row = observeRow("iron", rat(130n), rat(120n), rat(1n, 10n ** 9n), rat(0n));
    expect(readView({ ...good, total: [{ ...row, verdict: "equal" }] })).toBeNull();
    expect(readView({ ...good, total: [row], verdict: "equal" })).toBeNull();
    expect(readView({ ...good, total: [row], verdict: "different" })).not.toBeNull();
    expect(readView({ ...good, schema: "continuum-observe/1" })).toBeNull();
  });
});
