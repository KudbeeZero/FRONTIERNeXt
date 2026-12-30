// The guide as a player meets it: progress, skip, resume, account changes, refused saves.
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { applyGuideChange, readGuide, type GuideMark } from "@shared/onboarding";
import { advise, capacityOf, newBase, powerOf, ratesPerMinute, terrainOf, type BaseState, type TerritoryOverview } from "@shared/territory";
import { clearPrivateQueries } from "@/lib/accountCache";
import { FirstCampaignGuide, type FirstCampaignGuideProps } from "./FirstCampaignGuide";

const toasts = vi.hoisted(() => [] as string[]);
vi.mock("react-dom", () => ({ createPortal: (node: unknown) => node }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: (t: { title: string }) => toasts.push(t.title) }) }));
vi.mock("../commander/CommanderIdentityMark", () => ({ CommanderPortrait: () => createElement("img") }));
vi.mock("./GuideSpotlight", () => ({ GuideSpotlight: ({ targets }: { targets: string[] }) => createElement("i", { "data-targets": targets.join(",") }), revealTarget: () => {} }));

const terrain = terrainOf("plains", 60);
const inventory = { iron: 200, fuel: 150, crystal: 50, food: 80, research: 0 };
function overview(bases: BaseState[], collections = 0): TerritoryOverview {
  const territories = bases.map((base, i) => ({
    parcelId: `p${i}`, plotId: 7, lat: 0, lng: 0, terrain, influence: 100, defenseLevel: 1, underAttack: false, base,
    rates: ratesPerMinute(base.buildings, terrain), capacity: capacityOf(base.buildings), power: powerOf(base.buildings), advice: advise({ base, terrain, inventory }),
  }));
  return { serverNow: 1, inventory, starterAvailable: !bases.length, collections, territories, advice: advise({ base: null, terrain: null, inventory }), tutorial: [] };
}

let server: { lists: Record<string, string[]>; overviews: Record<string, TerritoryOverview>; signedIn: string; failSaves: boolean; posts: unknown[] };
const listeners = new Map<string, Set<(e: Event) => void>>();
let current: ReactTestRenderer | null = null;

beforeEach(() => {
  toasts.length = 0;
  listeners.clear();
  server = { lists: {}, overviews: { a: overview([]), b: overview([]) }, signedIn: "a", failSaves: false, posts: [] };
  vi.stubGlobal("document", { body: {}, querySelector: () => null });
  vi.stubGlobal("window", {
    addEventListener: (n: string, f: (e: Event) => void) => (listeners.get(n) ?? listeners.set(n, new Set()).get(n)!).add(f),
    removeEventListener: (n: string, f: (e: Event) => void) => listeners.get(n)?.delete(f),
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  });
  vi.stubGlobal("localStorage", { getItem: () => null, setItem() {}, removeItem() {} });
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
    if (url.includes("/api/territory/")) return json(server.overviews[url.split("/api/territory/")[1]]);
    const list = server.lists[server.signedIn] ?? [];
    if (init?.method === "POST") {
      if (server.failSaves) return json({ error: "Guide progress is not available right now" }, 500);
      const change = JSON.parse(String(init.body));
      server.posts.push(change);
      server.lists[server.signedIn] = applyGuideChange(list, change);
    }
    return json(readGuide(server.lists[server.signedIn] ?? []));
  });
});
afterEach(async () => { await act(async () => current?.unmount()); current = null; vi.unstubAllGlobals(); });

const settle = (ms = 0) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
const defaults: Omit<FirstCampaignGuideProps, "onGo"> = { playerId: "a", commander: { name: "Vesper", archetype: null }, commanderKnown: true, battles: 0, plotSelected: false, busy: false };

async function open(props: Partial<FirstCampaignGuideProps> = {}) {
  const client = new QueryClient({ defaultOptions: { mutations: { retryDelay: 1 } } });
  const onGo = vi.fn();
  const element = (p: Partial<FirstCampaignGuideProps>) => createElement(QueryClientProvider, { client }, createElement(FirstCampaignGuide, { ...defaults, onGo, ...props, ...p }));
  await act(async () => { current = create(element({})); });
  await settle(5); await settle(5);
  const root = current!.root;
  const byId = (id: string) => root.findAll((n) => typeof n.type === "string" && n.props["data-testid"] === id);
  return {
    client, onGo, byId,
    step: () => byId("guide-card")[0]?.props["data-step"] ?? null,
    click: async (id: string) => { await act(async () => byId(id)[0].props.onClick()); await settle(5); },
    render: async (p: Partial<FirstCampaignGuideProps>) => { await act(async () => current!.update(element(p))); await settle(5); await settle(5); },
    help: async (fromStart: boolean) => { await act(async () => listeners.get("frontier:open-guide")?.forEach((f) => f({ detail: { fromStart } } as unknown as Event))); await settle(5); },
    refetch: async () => { await act(async () => { await client.invalidateQueries({ queryKey: ["territory"] }); }); await settle(5); },
  };
}
const marks = (...m: GuideMark[]) => [...m.map((x) => `guide:${x}`), "guide:status=active"];

describe("a new player", () => {
  it("starts at the map, and picking a plot moves them on", async () => {
    const g = await open();
    expect(g.step()).toBe("explore");
    await g.render({ plotSelected: true });
    expect(g.step()).toBe("claim");
    expect(server.posts).toEqual([{ status: "active" }, { mark: "explore" }]);
  });

  it("waits for the arrival screens and for the Commander to load", async () => {
    const g = await open({ busy: true });
    expect(g.step()).toBeNull();
    expect(server.posts).toHaveLength(0);
    await g.render({ busy: false, commanderKnown: false });
    expect(g.step()).toBeNull();
    await g.render({ busy: false, commanderKnown: true });
    expect(g.step()).toBe("explore");
  });

  it("moves on when the server says it is done, with no extra request", async () => {
    server.lists.a = marks("explore", "base", "resources");
    server.overviews.a = overview([newBase(1)]);
    const g = await open();
    expect(g.step()).toBe("headquarters");
    server.overviews.a = overview([{ ...newBase(1), buildings: { headquarters: 1 } }]);
    await g.refetch();
    expect(g.step()).toBe("mine");
    expect(server.posts).toHaveLength(0);
  });

  it("reaches the end", async () => {
    server.lists.a = marks("explore", "base", "resources", "commander", "battle");
    server.overviews.a = overview([{ ...newBase(1), buildings: { headquarters: 1, mine: 1 } }], 1);
    const g = await open();
    expect(g.step()).toBe("market");
    await g.click("guide-next");
    expect(g.step()).toBe("next");
    await g.click("guide-next");
    expect(g.step()).toBeNull();
    expect(readGuide(server.lists.a).status).toBe("finished");
  });

  it("can go back and forward without losing the current objective", async () => {
    server.lists.a = marks("explore", "base", "resources");
    server.overviews.a = overview([newBase(1)]);
    const g = await open();
    await g.click("guide-back");
    expect(g.step()).toBe("resources");
    await g.click("guide-back");
    expect(g.step()).toBe("base");
    await g.click("guide-next");
    await g.click("guide-next");
    expect(g.step()).toBe("headquarters");
    expect(server.posts).toHaveLength(0);
  });
});

describe("skip, resume and reopen", () => {
  it("keeps the place when skipped, across a reload, and continues from Help", async () => {
    const g = await open();
    await g.click("guide-next");
    expect(g.step()).toBe("claim");
    await g.click("guide-skip");
    expect(g.step()).toBeNull();
    await act(async () => current!.unmount());
    const again = await open(); // a fresh page: a new cache, the same server
    expect(again.step()).toBeNull();
    await again.help(false);
    expect(again.step()).toBe("claim");
  });

  it("resumes halfway after a reload", async () => {
    server.lists.a = marks("explore", "base");
    server.overviews.a = overview([newBase(1)]);
    expect((await open()).step()).toBe("resources");
  });

  it("walks a finished player through every step again without repeating any action", async () => {
    server.lists.a = ["guide:status=finished"];
    server.overviews.a = overview([{ ...newBase(1), buildings: { headquarters: 1, mine: 1 } }], 2);
    const g = await open();
    expect(g.step()).toBeNull();
    await g.help(false);
    const seen = [g.step()];
    while (g.step() && seen.length < 20) { await g.click("guide-next"); if (g.step()) seen.push(g.step()); }
    expect(seen).toEqual(["explore", "claim", "base", "resources", "headquarters", "mine", "collect", "commander", "battle", "market", "next"]);
    expect(g.onGo).not.toHaveBeenCalled();
  });

  it("can be made small and opened again", async () => {
    const g = await open();
    await g.click("guide-collapse");
    expect(g.byId("guide-card")).toHaveLength(0);
    await g.click("guide-pill");
    expect(g.step()).toBe("explore");
  });
});

describe("people who already play", () => {
  it("are not put into the guide, but can open it, and finished objectives are recognised", async () => {
    server.overviews.a = overview([{ ...newBase(1), buildings: { headquarters: 2, mine: 1 } }], 4);
    const g = await open({ battles: 3 });
    expect(g.step()).toBeNull();
    expect(server.posts).toHaveLength(0);
    await g.help(false);
    expect(g.step()).toBe("base");
  });
});

describe("accounts", () => {
  it("shows the next player their own progress, not the last one's", async () => {
    server.lists.a = marks("explore", "base");
    server.overviews.a = overview([newBase(1)]);
    const g = await open();
    expect(g.step()).toBe("resources");
    await g.click("guide-back");
    server.signedIn = "b";
    clearPrivateQueries(g.client);
    await g.render({ playerId: "b" });
    expect(g.step()).toBe("explore");
    expect(readGuide(server.lists.a).marks).toEqual(["explore", "base"]);
  });
});

describe("when something is not possible", () => {
  it("says why, and lets the player leave it for later", async () => {
    server.lists.a = marks("explore");
    server.overviews.a = { ...overview([]), starterAvailable: false };
    const g = await open();
    expect(g.step()).toBe("claim");
    expect(g.byId("guide-blocked")).toHaveLength(1);
    await g.click("guide-later");
    expect(g.step()).toBe("base");
  });

  it("keeps going on screen and says so when progress cannot be saved", async () => {
    server.lists.a = marks();
    server.failSaves = true;
    const g = await open();
    await g.click("guide-next");
    await settle(30);
    expect(g.step()).toBe("claim");
    expect(g.byId("guide-unsaved")).toHaveLength(1);
  });

  it("offers a build timer something else to do", async () => {
    server.lists.a = marks("explore", "base", "resources");
    server.overviews.a = overview([{ ...newBase(1), construction: { type: "headquarters", level: 1, startedAt: 1, completesAt: 20_001 } }]);
    const g = await open();
    expect(g.byId("guide-waiting")).toHaveLength(1);
    await g.click("guide-meanwhile");
    expect(g.step()).toBe("commander");
    await g.click("guide-next");
    expect(g.step()).toBe("headquarters");
  });
});

describe("getting out of the way", () => {
  const land = () => { server.lists.a = marks("explore", "base", "resources"); server.overviews.a = overview([newBase(1)]); };

  it("shrinks while the player does the objective, says when it is done, and opens again for the next one", async () => {
    land();
    const g = await open();
    await g.click("guide-action");
    expect(g.step()).toBeNull();
    expect(g.byId("guide-pill")[0].props["data-step"]).toBe("headquarters");
    server.overviews.a = overview([{ ...newBase(1), construction: { type: "headquarters", level: 1, startedAt: 1, completesAt: 20_001 } }]);
    await g.refetch();
    expect(g.byId("guide-pill")).toHaveLength(1); // still small through the build timer
    expect(g.byId("guide-flash")).toHaveLength(0);
    server.overviews.a = overview([{ ...newBase(1), buildings: { headquarters: 1 } }]);
    await g.refetch();
    expect(g.step()).toBe("mine");
    expect(g.byId("guide-flash")).toHaveLength(1);
  });

  it("also shrinks when the player builds from the base window without using its button", async () => {
    land();
    const g = await open();
    expect(g.step()).toBe("headquarters");
    server.overviews.a = overview([{ ...newBase(1), construction: { type: "headquarters", level: 1, startedAt: 1, completesAt: 20_001 } }]);
    await g.refetch();
    expect(g.byId("guide-pill")).toHaveLength(1);
  });

  it("does not congratulate anyone for what was done before they arrived", async () => {
    server.lists.a = marks("explore", "base", "resources");
    server.overviews.a = overview([{ ...newBase(1), buildings: { headquarters: 1 } }]);
    expect((await open()).byId("guide-flash")).toHaveLength(0);
  });

  it("tells the game which objective is up, and when the guide has gone", async () => {
    land();
    const seen: unknown[] = [];
    const g = await open({ onStep: (s) => seen.push(s) });
    await g.click("guide-skip");
    expect(seen.filter((s, i) => s !== seen[i - 1])).toEqual([null, "headquarters", null]);
  });
});

describe("the end and what follows", () => {
  it("lists only real accomplishments and leads into the campaign", async () => {
    server.lists.a = marks("explore", "base", "resources", "battle", "market", "commander");
    server.overviews.a = overview([{ ...newBase(1), buildings: { headquarters: 1, mine: 1 } }], 1);
    const g = await open();
    expect(g.byId("guide-accomplishment")).toHaveLength(5);
    await g.click("guide-next");
    expect(g.byId("campaign-tracker")).toHaveLength(1);
    await g.click("campaign-hide");
    expect(g.byId("campaign-tracker")).toHaveLength(0);
  });

  it("does not put objectives in front of someone who never asked for the guide", async () => {
    server.overviews.a = overview([{ ...newBase(1), buildings: { headquarters: 2, mine: 1 } }], 4);
    const g = await open({ battles: 3 });
    expect(g.byId("campaign-tracker")).toHaveLength(0);
    await act(async () => listeners.get("frontier:open-campaign")?.forEach((f) => f({} as Event)));
    expect(g.byId("campaign-tracker")).toHaveLength(1);
  });
});
