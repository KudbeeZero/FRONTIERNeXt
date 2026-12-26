import { describe, expect, it } from "vitest";
import { QueryClient, MutationObserver } from "@tanstack/react-query";
import type { TerritoryOverview, TerritoryView } from "@shared/territory";
import { createJournal, MAX_ENTRIES } from "./journal";

const stock = (iron: number) => ({ iron, fuel: 0, crystal: 0, food: 0, research: 0 });
const view = (over: Partial<TerritoryView> = {}, iron = 10): TerritoryView =>
  ({ parcelId: "p1", plotId: 7, capacity: 300, rates: stock(6), terrain: { yield: 1 }, base: { buildings: { headquarters: 1 }, construction: null, stock: stock(iron), accruedAt: 0 }, ...over }) as TerritoryView;
const overview = (serverNow: number, t: TerritoryView = view()): TerritoryOverview => ({ serverNow, territories: [t] }) as TerritoryOverview;
const kinds = (j: ReturnType<typeof createJournal>) => j.entries().map((e) => e.kind);

describe("the browser journal", () => {
  it("starts with what it first saw and adds nothing while only time passes", () => {
    const j = createJournal();
    j.overview(overview(1_000));
    j.overview(overview(5_000, view({}, 10.4)));
    expect(kinds(j)).toEqual(["first-seen"]);
    expect(j.segments("p1")).toEqual([expect.objectContaining({ fromMs: 1_000, toMs: 5_000, ratePerMinute: stock(6), from: stock(10), to: stock(10.4) })]);
  });
  it("records a finished construction at the time the game gave, and the rate change", () => {
    const j = createJournal();
    j.overview(overview(1_000, view({ base: { buildings: { headquarters: 1 }, construction: { type: "mine", level: 1, startedAt: 500, completesAt: 3_000 }, stock: stock(0), accruedAt: 0 } })));
    j.overview(overview(5_000, view({ rates: stock(12), base: { buildings: { headquarters: 1, mine: 1 }, construction: null, stock: stock(1), accruedAt: 0 } })));
    const done = j.entries().find((e) => e.kind === "construction-finished")!;
    expect(done.atMs).toBe(3_000);
    expect(done.label).toContain("Mine level 1");
    expect(kinds(j)).toContain("rate-changed");
    expect(j.segments("p1")).toHaveLength(1);
    expect(j.segments("p1")[0].ratePerMinute).toBeNull();
  });
  it("says plainly when it was not watching, and does not join the two sides of the gap", () => {
    const j = createJournal();
    j.overview(overview(1_000));
    j.overview(overview(3_600_000));
    expect(kinds(j)).toEqual(["first-seen", "gap"]);
    expect(j.segments("p1")).toEqual([]);
  });
  it("marks a full store once, and claims no loss amount", () => {
    const j = createJournal();
    j.overview(overview(1_000, view({}, 299)));
    j.overview(overview(5_000, view({}, 300)));
    j.overview(overview(9_000, view({}, 300)));
    const full = j.entries().filter((e) => e.kind === "store-full");
    expect(full).toHaveLength(1);
    expect(full[0].label).toContain("amount lost is not measured");
  });
  it("records the player's own actions from the game's mutations, including refusals", async () => {
    const client = new QueryClient();
    const j = createJournal();
    const stop = j.attach(client);
    const run = (kind: string, fn: () => Promise<unknown>, variables: unknown) =>
      new MutationObserver(client, { mutationKey: ["territory-action", kind], mutationFn: fn }).mutate(variables as never).catch(() => {});
    await run("collect", async () => ({ moved: stock(42) }), "p1");
    await run("build", async () => { throw new Error('409: {"error":"Not enough iron"}'); }, { parcelId: "p1", building: "mine", targetLevel: 1 });
    stop();
    await run("collect", async () => ({ moved: stock(1) }), "p1");
    expect(j.entries().map((e) => e.label)).toEqual(["Collected 42 iron", expect.stringContaining("Not enough iron")]);
    expect(j.entries()[1].kind).toBe("refused");
  });
  it("is bounded, and survives a refresh through storage", () => {
    const saved = new Map<string, string>();
    const storage = { getItem: (k: string) => saved.get(k) ?? null, setItem: (k: string, v: string) => void saved.set(k, v) };
    const j = createJournal(storage);
    for (let i = 0; i < MAX_ENTRIES + 20; i++) j.overview(overview(i * 100_000));
    expect(j.entries()).toHaveLength(MAX_ENTRIES);
    expect(createJournal(storage).entries()).toHaveLength(MAX_ENTRIES);
    saved.set([...saved.keys()][0], "not json");
    expect(createJournal(storage).entries()).toEqual([]);
  });
});
