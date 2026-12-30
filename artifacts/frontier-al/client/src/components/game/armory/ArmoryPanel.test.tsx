// The Armory must never look as if nothing happened: refusals, costs and requirements are always in words.
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { queryClient } from "@/lib/queryClient";
import { ArmoryPanel } from "./ArmoryPanel";
import { UniversityPanel } from "../university/UniversityPanel";

const spec = (id: string, name: string) => ({ id, name, category: "ballistic", tier: 1, damage: 10, rangeKm: 300, unlock: { badge: "marksman", tier: "bronze" } });
let server: { catalogDown: boolean; refusal: string | null; owned: boolean; loadout: string[]; posts: string[]; lessonsDown: boolean };
let badge = "marksman";
let current: ReactTestRenderer | null = null;

beforeEach(async () => {
  const { BADGE_KEYS } = await import("@shared/weapons");
  badge = BADGE_KEYS[0];
  server = { catalogDown: false, refusal: null, owned: false, loadout: [], posts: [], lessonsDown: false };
  queryClient.clear();
  queryClient.setDefaultOptions({ queries: { ...queryClient.getDefaultOptions().queries, retry: false } });
  vi.stubGlobal("localStorage", { getItem: () => null, setItem() {}, removeItem() {} });
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
    if (url.includes("/university/passed")) return server.lessonsDown ? json({ error: "down" }, 500) : json({ passed: [] });
    if (init?.method === "POST") {
      server.posts.push(url);
      if (server.refusal) return json({ error: server.refusal }, 400);
      if (url.includes("unlock")) server.owned = true;
      return json({ ok: true });
    }
    if (server.catalogDown) return json({ error: "down" }, 500);
    const open = { ...spec("open", "Open Rocket"), unlock: { badge, tier: "bronze" } };
    const shut = { ...spec("shut", "Shut Rocket"), unlock: { badge, tier: "gold" } };
    return json({
      profile: { attributes: {}, archetypeId: null, badges: {}, ownedWeapons: server.owned ? [{ id: "w1", specId: "open", upgradeTier: 0 }] : [], loadout: server.loadout },
      entries: [
        { spec: open, unlocked: true, owned: server.owned, fireCost: 1, unlockCost: 40 },
        { spec: shut, unlocked: false, owned: false, fireCost: 1, unlockCost: 90 },
      ],
    });
  });
});
afterEach(async () => { await act(async () => current?.unmount()); current = null; vi.unstubAllGlobals(); });

const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 20)); });
async function show(node: React.ReactNode) {
  await act(async () => { current = create(<QueryClientProvider client={queryClient}>{node}</QueryClientProvider>); });
  await settle();
  const root = current!;
  const text = (n: any = root.toJSON()): string => (n == null ? "" : typeof n === "string" ? n : Array.isArray(n) ? n.map(text).join("") : text(n.children));
  const button = (label: string) => root.root.findAll((n) => n.type === "button" && text(n.children.map((c: any) => (typeof c === "string" ? c : null))).startsWith(label))[0];
  const press = async (label: string) => { await act(async () => button(label).props.onClick()); await settle(); };
  return { text, button, press };
}

describe("Armory", () => {
  it("shows the server's reason beside the weapon when it refuses", async () => {
    server.refusal = "Not enough ASCEND";
    const ui = await show(<ArmoryPanel playerId="a" ascend={500} />);
    await ui.press("Unlock for 40 ASCEND");
    expect(server.posts).toHaveLength(1);
    expect(current!.root.findByProps({ "data-testid": "armory-notice" }).props.role).toBe("alert");
    expect(ui.text()).toContain("Not enough ASCEND");
    expect(ui.text()).not.toContain("It is yours");
  });

  it("says how much is missing and does not offer an unlock the player cannot pay", async () => {
    const ui = await show(<ArmoryPanel playerId="a" ascend={12.5} />);
    expect(ui.button("Unlock for 40 ASCEND").props.disabled).toBe(true);
    expect(ui.text()).toContain("You need 28 more ASCEND.");
  });

  it("does not call a player poor when the balance is not known", async () => {
    const ui = await show(<ArmoryPanel playerId="a" />);
    expect(ui.button("Unlock for 40 ASCEND").props.disabled).toBe(false);
    expect(ui.text()).not.toContain("more ASCEND.");
  });

  it("explains what a locked weapon needs", async () => {
    const ui = await show(<ArmoryPanel playerId="a" ascend={500} />);
    expect(ui.text()).toMatch(/Needs .+ at Gold\. You are at no tier\. Put points into .+ to raise it\./);
  });

  it("offers Equip once a weapon is unlocked", async () => {
    const ui = await show(<ArmoryPanel playerId="a" ascend={500} />);
    await ui.press("Unlock for 40 ASCEND");
    expect(ui.button("Equip")).toBeTruthy();
    expect(ui.text()).toContain("Nothing equipped, so every weapon you own can be fired.");
  });

  it("recovers from a failed load with Try again", async () => {
    server.catalogDown = true;
    const ui = await show(<ArmoryPanel playerId="a" ascend={1} />);
    expect(ui.text()).toContain("The Armory could not be loaded. Your weapons are safe.");
    server.catalogDown = false;
    await ui.press("Try again");
    expect(ui.text()).toContain("Open Rocket");
  });
});

describe("Lessons", () => {
  it("does not claim zero progress when progress failed to load, and still lets the player learn", async () => {
    server.lessonsDown = true;
    const ui = await show(<UniversityPanel playerId="a" />);
    expect(ui.text()).toContain("Your progress could not be loaded");
    expect(ui.text()).not.toContain("0 of");
    server.lessonsDown = false;
    await ui.press("Try again");
    expect(ui.text()).toContain("0 of");
    expect(ui.text()).toContain("Start with");
  });
});
