// The large Armory and Academy use the same rules and server calls as the small panels.
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { queryClient } from "@/lib/queryClient";
import { CURRICULUM } from "@shared/university";
import { ArmoryPanel, type CatalogEntry } from "@/components/game/armory/ArmoryPanel";
import { comparedWith } from "@/components/game/armory/ArmoryBench";
import { UniversityPanel } from "@/components/game/university/UniversityPanel";
import { TRACKS } from "@/components/game/university/AcademyHall";

let view: ReactTestRenderer | null = null;
let posts: { url: string; body: unknown }[] = [];
let refusal: string | null = null;
const entry = (id: string, category: string, unlocked: boolean, owned = false) =>
  ({ spec: { id, name: `Weapon ${id}`, category, tier: 1, damage: 10, rangeKm: 300, splashRadius: 1, cooldownMs: 1500000, unlock: { badge: "marksman", tier: "bronze" } }, unlocked, owned, fireCost: 1, unlockCost: 40 }) as unknown as CatalogEntry;

beforeEach(async () => {
  const { BADGE_KEYS } = await import("@shared/weapons");
  posts = []; refusal = null; queryClient.clear();
  queryClient.setDefaultOptions({ queries: { ...queryClient.getDefaultOptions().queries, retry: false } });
  vi.stubGlobal("localStorage", { getItem: () => null, setItem() {}, removeItem() {} });
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
    if (init?.method === "POST") { posts.push({ url, body: JSON.parse(String(init.body)) }); return refusal ? json({ error: refusal }, 400) : json({ ok: true }); }
    if (url.includes("/university/passed")) return json({ passed: [CURRICULUM[0].id] });
    const entries = [entry("open", "ballistic", true), entry("shut", "cruise", false)];
    for (const e of entries) e.spec.unlock.badge = BADGE_KEYS[0];
    return json({ profile: { attributes: {}, archetypeId: null, badges: {}, ownedWeapons: [], loadout: [] }, entries });
  });
});
afterEach(async () => { await act(async () => view?.unmount()); view = null; vi.unstubAllGlobals(); });

const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 20)); });
async function show(node: React.ReactNode) {
  await act(async () => { view = create(<QueryClientProvider client={queryClient}>{node}</QueryClientProvider>); });
  await settle();
}
const text = (n: any = view!.toJSON()): string => (n == null ? "" : typeof n === "string" ? n : Array.isArray(n) ? n.map(text).join("") : text(n.children));
const id = (testId: string) => view!.root.findAll((n) => typeof n.type === "string" && n.props["data-testid"] === testId)[0];
const button = (label: string) => view!.root.findAll((n) => n.type === "button" && n.children.join("").startsWith(label))[0];
const press = async (node: { props: any }) => { await act(async () => node.props.onClick()); await settle(); };

describe("the Armory room", () => {
  it("unlocks through the same call and shows a refusal beside the weapon", async () => {
    refusal = "Not enough ASCEND";
    await show(<ArmoryPanel wide playerId="a" ascend={500} />);
    await press(button("Unlock for 40 ASCEND"));
    expect(posts).toEqual([{ url: expect.stringContaining("/api/weapons/unlock"), body: { playerId: "a", specId: "open" } }]);
    expect(id("armory-notice").props.role).toBe("alert");
    expect(text(id("armory-inspect") as any)).toBeDefined();
    expect(text()).toContain("Not enough ASCEND");
  });
  it("cannot unlock what the player cannot pay", async () => {
    await show(<ArmoryPanel wide playerId="a" ascend={12.5} />);
    expect(button("Unlock for 40 ASCEND").props.disabled).toBe(true);
    expect(text()).toContain("You need 28 more ASCEND.");
  });
  it("explains a locked weapon when it is picked, and offers no unlock", async () => {
    await show(<ArmoryPanel wide playerId="a" ascend={500} />);
    await press(id("weapon-shut"));
    expect(text()).toMatch(/Put points into .+ to raise it\./);
    expect(button("Unlock for")).toBeUndefined();
  });
  it("compares with an equipped weapon of the same kind first, and with nothing when none is owned", () => {
    const all = [entry("a", "cruise", true, true), entry("b", "ballistic", true, true), entry("c", "ballistic", true)];
    expect(comparedWith(all[2], all, (e) => (e.spec.id === "c" ? "open" : "equipped"))?.spec.id).toBe("b");
    expect(comparedWith(all[2], all, () => "open")).toBeNull();
  });
});

describe("the Academy room", () => {
  it("lists every lesson exactly once", () => {
    const listed = TRACKS.flatMap((t) => CURRICULUM.filter((m) => t.systems.includes(m.system)).map((m) => m.id));
    expect([...listed].sort()).toEqual(CURRICULUM.map((m) => m.id).sort());
  });
  it("shows what a lesson teaches before it is started, and nothing is saved by looking", async () => {
    await show(<UniversityPanel wide playerId="a" />);
    const m = CURRICULUM[3];
    await press(id(`lesson-${m.id}`));
    expect(text()).toContain(m.summary);
    await press(id("lesson-next"));
    expect(id("academy-lesson")).toBeTruthy();
    expect(text()).toContain(m.steps[0].body);
    expect(posts).toEqual([]);
  });
});
