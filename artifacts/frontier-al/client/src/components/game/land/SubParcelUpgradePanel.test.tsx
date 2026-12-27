import { beforeEach, describe, expect, it, vi } from "vitest";
import TestRenderer, { act } from "react-test-renderer";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { SubParcelUpgradePanel } from "./SubParcelUpgradePanel";

const api = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("@/lib/queryClient", () => ({ apiRequest: api.request, queryClient: { invalidateQueries: () => {} }, resolveApiUrl: (u: string) => u }));

const sp = { id: "sp1", parentPlotId: 7, subIndex: 0, ownerId: "me", archetype: null, archetypeLevel: 0, energyAlignment: null, improvements: [] };
const player = { id: "me", ascend: 1000, iron: 1000, fuel: 1000, playerFactionId: "NEXUS-7" };
const element = (over: object = {}) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { queryFn: async () => ({ listings: [] }), retry: false }, mutations: { retry: false } } })}>
    <SubParcelUpgradePanel {...({ sp: { ...sp, ...over }, player, parentPlotId: 7, biome: "plains", onClose: () => {} } as unknown as React.ComponentProps<typeof SubParcelUpgradePanel>)} />
  </QueryClientProvider>
);
const render = async () => { let root!: TestRenderer.ReactTestRenderer; await act(async () => { root = TestRenderer.create(element()); }); return root; };
const text = (n: TestRenderer.ReactTestInstance): string => n.children.map((c) => (typeof c === "string" ? c : text(c))).join("");
const buttons = (r: TestRenderer.ReactTestRenderer) => r.root.findAll((n) => n.type === "button");
const press = async (r: TestRenderer.ReactTestRenderer, label: RegExp) => {
  const b = buttons(r).find((x) => label.test(text(x)));
  if (!b) throw new Error(`no button ${label}: ${buttons(r).map(text).join(" | ")}`);
  await act(async () => { b.props.onClick(); });
  await act(async () => { await new Promise((f) => setTimeout(f, 0)); });
};
const all = (r: TestRenderer.ReactTestRenderer) => text(r.root);
const refuse = (status: number, error: string) => api.request.mockRejectedValue(new Error(`${status}: ${JSON.stringify({ error })}`));

beforeEach(() => { api.request.mockReset(); });

describe("assigning a subplot's archetype", () => {
  it("sends only the values the server accepts", async () => {
    api.request.mockResolvedValue({});
    const root = await render();
    await press(root, /^Fortress/i);
    await press(root, /Citadel|III|Level 3/i);
    await press(root, /^Assign/);
    expect(api.request).toHaveBeenCalledWith("POST", "/api/sub-parcels/sp1/archetype", { playerId: "me", archetype: "fortress", archetypeLevel: 3 });
  });
  it("keeps the choice after a refusal, gives the server's reason and claims no success", async () => {
    refuse(400, "Composition limit reached");
    const root = await render();
    await press(root, /^Trade/i);
    await press(root, /^Assign/);
    expect(all(root)).toContain("Composition limit reached");
    expect(all(root)).not.toContain('{"error"');
    expect(buttons(root).some((b) => /^Assign/.test(text(b)))).toBe(true);
  });
  it("drops the old reason when another archetype is chosen", async () => {
    refuse(400, "Composition limit reached");
    const root = await render();
    await press(root, /^Trade/i);
    await press(root, /^Assign/);
    await press(root, /^Resource/i);
    expect(all(root)).not.toContain("Composition limit reached");
  });
  it("starts afresh for another subplot, so a choice made for one is never assigned to the next", async () => {
    const root = await render();
    await press(root, /^Trade/i);
    await act(async () => { root.update(element({ id: "sp2", subIndex: 1 })); });
    expect(buttons(root).some((b) => /^Assign/.test(text(b)))).toBe(false);
  });
});

describe("a refused construction", () => {
  it("gives the server's reason, not the raw response", async () => {
    refuse(400, "Sub-parcel is under attack");
    const root = await render();
    await press(root, /Turret/);
    expect(all(root)).toContain("Sub-parcel is under attack");
    expect(all(root)).not.toContain('{"error"');
  });
});
