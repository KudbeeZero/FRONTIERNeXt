import { describe, expect, it } from "vitest";
import { rat } from "@shared/continuumShadow";
import { observeRow } from "@shared/continuumObserve";
import { createObserverClient, mergeEvents, readView } from "./observer";
import { observeView } from "./observeFixture";

const answer = (status: number, body: unknown = {}) => async () => new Response(JSON.stringify(body), { status });

describe("the observer client", () => {
  it("tells off, not watched, unavailable and ok apart", async () => {
    expect(await createObserverClient(answer(404)).probe()).toBe("off");
    expect(await createObserverClient(answer(200, {})).probe()).toBe("on");
    expect((await createObserverClient(answer(404)).view("p1", 0)).kind).toBe("unwatched");
    expect((await createObserverClient(answer(500)).view("p1", 0)).kind).toBe("unavailable");
    expect((await createObserverClient(async () => { throw new Error("down"); }).view("p1", 0)).kind).toBe("unavailable");
    expect((await createObserverClient(answer(200, observeView())).view("p1", 0)).kind).toBe("ok");
  });
  it("asks only for events after the last one it holds, and only reads", async () => {
    const asked: [string, RequestInit | undefined][] = [];
    await createObserverClient(async (path, init) => { asked.push([path, init]); return answer(200, observeView())(); }).view("p 1", 4);
    expect(asked[0][0]).toBe("/api/dev/continuum/observe?parcelId=p%201&after=4");
    expect(asked[0][1]?.method).toBe("GET");
  });
  it("rejects an answer that claims better agreement than its numbers", () => {
    const good = observeView();
    expect(readView(good)).not.toBeNull();
    const row = observeRow("iron", rat(130n), rat(120n), rat(1n, 10n ** 9n), rat(0n));
    expect(readView({ ...good, total: [{ ...row, verdict: "equal" }] })).toBeNull();
    expect(readView({ ...good, total: [row], verdict: "equal" })).toBeNull();
    expect(readView({ ...good, total: [row], verdict: "different" })).not.toBeNull();
    expect(readView({ ...good, schema: "other" })).toBeNull();
  });
  it("keeps each event once, in order, and bounded", () => {
    const e = (seq: number) => ({ ...observeView().events[0], seq });
    expect(mergeEvents([e(1), e(2)], [e(2), e(3)]).map((x) => x.seq)).toEqual([1, 2, 3]);
    expect(mergeEvents([], Array.from({ length: 250 }, (_, i) => e(i + 1)))).toHaveLength(200);
  });
});
