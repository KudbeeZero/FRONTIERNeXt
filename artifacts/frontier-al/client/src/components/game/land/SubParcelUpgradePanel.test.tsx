import { beforeEach, describe, expect, it, vi } from "vitest";
import TestRenderer, { act } from "react-test-renderer";
import { onlineManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { SubParcelUpgradePanel } from "./SubParcelUpgradePanel";

const api = vi.hoisted(() => ({ request: vi.fn(), invalidate: vi.fn() }));
vi.mock("@/lib/queryClient", () => ({ apiRequest: api.request, queryClient: { invalidateQueries: api.invalidate }, resolveApiUrl: (u: string) => u }));

const sp = { id: "sp1", parentPlotId: 7, subIndex: 0, ownerId: "me", archetype: null, archetypeLevel: 0, energyAlignment: null, improvements: [] };
const player = { id: "me", ascend: 1000, iron: 1000, fuel: 1000, playerFactionId: "NEXUS-7" };
let listings: object[] = [];
const element = (over: object = {}) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { queryFn: async () => ({ listings }), retry: false }, mutations: { retry: false } } })}>
    <SubParcelUpgradePanel {...({ sp: { ...sp, ...over }, player, parentPlotId: 7, biome: "plains", onClose: () => {} } as unknown as React.ComponentProps<typeof SubParcelUpgradePanel>)} />
  </QueryClientProvider>
);
const render = async () => {
  let root!: TestRenderer.ReactTestRenderer;
  await act(async () => { root = TestRenderer.create(element()); });
  await act(async () => { await new Promise((f) => setTimeout(f, 0)); }); // the listings have loaded
  return root;
};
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

beforeEach(() => { api.request.mockReset(); api.invalidate.mockReset(); listings = []; });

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

describe("listing a subplot for sale", () => {
  const price = (r: TestRenderer.ReactTestRenderer) => r.root.findByType("input");
  const enter = async (r: TestRenderer.ReactTestRenderer, value: string) => { await act(async () => { price(r).props.onChange({ target: { value } }); }); };
  const button = (r: TestRenderer.ReactTestRenderer, label: string) => buttons(r).find((b) => text(b) === label)!;
  const open = { id: "l1", subParcelId: "sp1", status: "open", askPriceAscend: 25 };

  it("gives the server's reason for a refused listing, keeps the price and claims no listing", async () => {
    refuse(400, "Sub-parcel is already listed for sale");
    const root = await render();
    await enter(root, "25");
    await press(root, /^List for Sale$/);
    expect(all(root)).toContain("Sub-parcel is already listed for sale");
    expect(all(root)).not.toContain('{"error"');
    expect(all(root)).not.toContain("Listed:");
    expect(price(root).props.value).toBe("25");
    expect(button(root, "List for Sale").props.disabled).toBe(false);
  });

  it("gives the server's reason for a refused cancellation and still shows the listing", async () => {
    listings = [open];
    refuse(401, "Authentication required");
    const root = await render();
    await press(root, /^Cancel Listing$/);
    expect(all(root)).toContain("Authentication required");
    expect(all(root)).toContain("Listed: 25 ASCEND");
    expect(button(root, "Cancel Listing").props.disabled).toBe(false);
    // The listing may have been sold or cancelled elsewhere: ask the server again.
    expect(api.invalidate).toHaveBeenCalledWith({ queryKey: ["/api/sub-parcels/listings"] });
  });

  it("reports at once that an offline request did not reach the server, so nothing is sent later", async () => {
    api.request.mockRejectedValue(new TypeError("Failed to fetch"));
    onlineManager.setOnline(false);
    try {
      const root = await render();
      await enter(root, "25");
      await press(root, /^List for Sale$/);
      expect(all(root)).toContain("Could not reach the server");
      expect(api.request).toHaveBeenCalledTimes(1);
    } finally {
      onlineManager.setOnline(true);
    }
  });

  it("cannot be sent twice while the first request is waiting", async () => {
    api.request.mockReturnValue(new Promise(() => {}));
    const root = await render();
    await enter(root, "25");
    await press(root, /^List for Sale$/);
    expect(button(root, "List for Sale").props.disabled).toBe(true);
    await enter(root, "30");
    expect(button(root, "List for Sale").props.disabled).toBe(true);
  });

  it("drops the old reason when the price is changed", async () => {
    refuse(400, "Sub-parcel is already listed for sale");
    const root = await render();
    await enter(root, "25");
    await press(root, /^List for Sale$/);
    await enter(root, "30");
    expect(all(root)).not.toContain("already listed");
  });
});

describe("the typed listing price", () => {
  const input = (r: TestRenderer.ReactTestRenderer) => r.root.findByType("input");
  const enter = async (r: TestRenderer.ReactTestRenderer, value: string) => { await act(async () => { input(r).props.onChange({ target: { value } }); }); };
  const list = (r: TestRenderer.ReactTestRenderer) => buttons(r).find((b) => text(b) === "List for Sale")!;
  // As a player would: a disabled button does nothing.
  const submit = async (r: TestRenderer.ReactTestRenderer) => { if (!list(r).props.disabled) await press(r, /^List for Sale$/); };
  const RULE = "Enter a whole number from 1 to 100000.";

  it("is a text field, so the browser hands over exactly what was typed", async () => {
    const root = await render();
    expect(input(root).props.type).toBe("text");
    expect(input(root).props.inputMode).toBe("numeric");
  });

  it.each(["1", "100000", "250"])("sends %s as that number and says what was listed", async (typed) => {
    api.request.mockResolvedValue({});
    const root = await render();
    await enter(root, typed);
    await submit(root);
    expect(api.request).toHaveBeenCalledWith("POST", "/api/sub-parcels/listings", { sellerId: "me", subParcelId: "sp1", askPriceAscend: Number(typed) });
    expect(all(root)).toContain(`Listed for ${typed} ASCEND.`);
    expect(all(root)).not.toContain(RULE);
  });

  it.each(["0", "100001", "-5", "1e3", "12.9", "12.0", "abc", "1,000", "007", "0x10", "99999999999999999999"])("sends nothing for %s, says why and keeps it", async (typed) => {
    const root = await render();
    await enter(root, typed);
    await submit(root);
    expect(api.request).not.toHaveBeenCalled();
    expect(all(root)).toContain(RULE);
    expect(input(root).props.value).toBe(typed);
  });

  it("asks for nothing while the field is empty", async () => {
    const root = await render();
    expect(list(root).props.disabled).toBe(true);
    expect(all(root)).not.toContain(RULE);
  });

  it("can be corrected after a mistake", async () => {
    api.request.mockResolvedValue({});
    const root = await render();
    await enter(root, "1e3");
    await enter(root, "1000");
    expect(all(root)).not.toContain(RULE);
    await submit(root);
    expect(api.request).toHaveBeenCalledWith("POST", "/api/sub-parcels/listings", { sellerId: "me", subParcelId: "sp1", askPriceAscend: 1000 });
  });
});
