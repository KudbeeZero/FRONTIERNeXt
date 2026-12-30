// The War Room, My Land and Marketplace rooms, and the building cards of a base: what they show, and what their buttons ask for.
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Battle, LandParcel, Player } from "@shared/schema";
import { newBase, ratesPerMinute, terrainOf, type TerritoryOverview, type TerritoryView } from "@shared/territory";
import { queryClient } from "@/lib/queryClient";
import { WarRoomHall } from "@/components/game/warroom/WarRoomHall";
import { mapPoint } from "@/components/game/warroom/TacticalMap";
import { LandHall } from "@/components/game/land/LandHall";
import { MarketHall } from "@/components/game/destination/MarketHall";
import { BattlePlanner } from "@/components/game/BattlePlanner";
import { PlotOutput } from "@/components/game/PlotOutput";
import { BuildingCard } from "@/components/game/territory/BuildingCard";

let view: ReactTestRenderer | null = null;
let targetsUp = true;
beforeEach(() => {
  targetsUp = true; queryClient.clear();
  queryClient.setDefaultOptions({ queries: { ...queryClient.getDefaultOptions().queries, retry: false } });
  vi.stubGlobal("localStorage", { getItem: () => null, setItem() {}, removeItem() {} });
  vi.stubGlobal("requestAnimationFrame", () => 0); vi.stubGlobal("cancelAnimationFrame", () => {});
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes("/attackable")) return targetsUp ? Response.json({ parcels: [{ id: "x", plotId: 77, biome: "desert", ownerId: "b", defenseLevel: 3, lat: 0, lng: 0, ironStored: 5, fuelStored: 0, crystalStored: 0 }] }) : new Response("{}", { status: 500 });
    return Response.json([]);
  });
});
afterEach(async () => { await act(async () => view?.unmount()); view = null; vi.unstubAllGlobals(); });

const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 20)); });
async function show(node: React.ReactNode) { await act(async () => { view = create(<QueryClientProvider client={queryClient}>{node}</QueryClientProvider>); }); await settle(); }
const text = (n: any = view!.toJSON()): string => (n == null ? "" : typeof n === "string" ? n : Array.isArray(n) ? n.map(text).join("") : text(n.children));
const inside = (n: any): string => (typeof n === "string" ? n : n.children.map(inside).join(""));
const id = (t: string) => view!.root.findAll((n) => typeof n.type === "string" && n.props["data-testid"] === t)[0];
const buttons = (label: string, root = view!.root) => root.findAll((n) => n.type === "button" && inside(n).includes(label));
const press = async (n: { props: any }) => { await act(async () => n.props.onClick()); await settle(); };

const T = Date.now();
const battle = (bid: string, attackerId: string, defenderId: string, o: Partial<Battle> = {}) => ({ id: bid, attackerId, defenderId, targetParcelId: "p1", attackerPower: 40, defenderPower: 30, startTs: T - 60_000, resolveTs: T + 60_000, status: "pending", ...o }) as Battle;
const players = [{ id: "a", name: "Asha" }, { id: "b", name: "Bo" }, { id: "k", name: "KRONOS", isAI: true }] as Player[];
const parcels = [{ id: "p1", plotId: 12, lat: 10, lng: 20, biome: "plains", ownerId: "a" }] as unknown as LandParcel[];

describe("the War Room", () => {
  const calls: string[] = [];
  const room = (battles: Battle[], me: string) => show(<WarRoomHall battles={battles} events={[]} players={players} parcels={parcels} player={players.find((p) => p.id === me)!} status={() => ({ title: "Ready to lead", detail: "" }) as never}
    onWatch={(b) => calls.push(`watch ${b}`)} onShowPlot={(p) => calls.push(`show ${p}`)} onAttack={(p) => calls.push(`attack ${p}`)} onDefences={(p) => calls.push(`base ${p}`)} recon={<p>drones</p>} />);

  it("puts an attack on you under Incoming, with a way to your base", async () => {
    await room([battle("1", "b", "a")], "a");
    expect(inside(id("war-threats"))).toContain("Bo against You");
    calls.length = 0;
    await press(buttons("Open base")[0]); await press(buttons("Watch")[0]);
    expect(calls).toEqual(["base p1", "watch 1"]);
  });
  it("shows the same attack to its attacker as their own operation, not as a threat", async () => {
    await room([battle("1", "b", "a")], "b");
    expect(inside(id("war-threats"))).toContain("Nobody is attacking you.");
    expect(text()).toContain("You against Asha");
    expect(buttons("Open base")).toHaveLength(0);
  });
  it("reports who won, and can be narrowed to your own battles", async () => {
    await room([battle("1", "b", "k", { status: "resolved", outcome: "defender_wins", resolveTs: T - 1000 } as Partial<Battle>)], "a");
    expect(inside(id("war-reports"))).toContain("KRONOS held");
    await press(buttons("Yours")[0]);
    expect(inside(id("war-reports"))).toContain("You have not fought yet.");
  });
  it("attacks the plot that was chosen", async () => {
    await room([], "a"); calls.length = 0;
    await press(buttons("Attack", id("war-room"))[0]);
    expect(calls).toEqual(["attack x"]);
  });
  it("does not offer a player their own land as a target", async () => {
    await room([], "b"); expect(text()).not.toContain("#77");
  });
  it("says so when targets cannot be loaded, and loads them on request", async () => {
    targetsUp = false; await room([], "a");
    expect(text()).toContain("Targets could not be loaded.");
    targetsUp = true; await press(buttons("Try again")[0]);
    expect(text()).toContain("#77");
  });
  it("places a plot where the globe's picture has it", () => {
    expect(mapPoint({ lat: 0, lng: 0 })).toEqual({ x: 600, y: 300 });
    expect(mapPoint({ lat: 90, lng: -180 })).toEqual({ x: 0, y: 0 });
  });
});

const land = (plotId: number, o: Partial<TerritoryView> = {}) => ({ parcelId: `p${plotId}`, plotId, lat: 0, lng: 0, terrain: terrainOf("plains", 100), influence: 100, defenseLevel: 1, underAttack: false, base: { ...newBase(T), buildings: { headquarters: 1, mine: 1 } }, rates: { iron: 8, fuel: 0, crystal: 1, food: 0, research: 0 }, capacity: 300, power: { supply: 10, demand: 8, efficiency: 1 }, advice: { title: "Build the Power Plant", detail: "" }, ...o }) as TerritoryView;
const stock = (iron: number) => ({ iron, fuel: 90, crystal: 50, food: 80, research: 0 });

describe("My Land", () => {
  const hall = (overview: TerritoryOverview | null, failed = false, onRetry = () => {}) => show(<LandHall overview={overview} failed={failed} onRetry={onRetry} stores={null} claims={null} onOpenBase={() => {}} onShow={() => {}} onFindLand={() => {}} />);
  it("shows each territory's output, power and any attack", async () => {
    await hall({ territories: [land(5, { underAttack: true, power: { supply: 10, demand: 16, efficiency: 0.625 } })] } as TerritoryOverview);
    const card = inside(id("land-territory-5"));
    expect(card).toContain("Under attack"); expect(card).toContain("8.0 iron, 1.0 crystal"); expect(card).toContain("16 of 10 used, too little");
  });
  it("tells loading, failure and no land apart", async () => {
    await hall(null); expect(text()).toContain("Loading your territories");
    const retry = vi.fn(); await hall(null, true, retry); await press(buttons("Try again")[0]); expect(retry).toHaveBeenCalledOnce();
    await hall({ territories: [] } as unknown as TerritoryOverview); expect(text()).toContain("You hold no land yet.");
  });
});

describe("the War Table", () => {
  it("names the owner of the target", async () => {
    const plot = { ...parcels[0], ownerId: "a", defenseLevel: 1, richness: 50, improvements: [] } as unknown as LandParcel;
    await show(<BattlePlanner {...({ player: players[1], allParcels: [plot], ownedParcels: [], selectedParcel: plot, onSelectTarget() {}, sourceParcelId: null, onSourceParcelChange() {}, troops: 1, onTroopsChange() {}, extraIron: 0, onExtraIronChange() {}, extraFuel: 0, onExtraFuelChange() {}, battles: [], ownerName: (i: string) => players.find((p) => p.id === i)?.name } as any)} />);
    expect(text()).toContain("Owner: Asha");
  });
});

describe("the Marketplace frame", () => {
  it("never shows an unknown balance as zero", async () => {
    await show(<MarketHall stores={null} note="">x</MarketHall>);
    expect(text()).toContain("Not known"); expect(text()).not.toMatch(/Iron0/);
  });
});

describe("the plot card", () => {
  it("shows the output the base would really have", async () => {
    await show(<PlotOutput parcel={{ biome: "plains", richness: 50, yieldMultiplier: 1 }} />);
    const real = ratesPerMinute({ headquarters: 1, mine: 1 }, terrainOf("plains", 50));
    expect(text()).toContain(`${real.iron.toFixed(1)} iron, ${real.crystal.toFixed(1)} crystal`);
  });
});

describe("a building card", () => {
  const card = (type: "farm" | "mine", iron: number, onBuild = () => {}) => show(<BuildingCard type={type} territory={land(5)} inventory={stock(iron)} busy={false} onBuild={onBuild} />);
  it("asks for the level it shows", async () => {
    const onBuild = vi.fn(); await card("farm", 500, onBuild); await press(id("button-build-farm"));
    expect(onBuild).toHaveBeenCalledWith(1); expect(text()).toContain("The base would run short of power.");
  });
  it("explains why it cannot start", async () => {
    await card("farm", 10); expect(id("button-build-farm").props.disabled).toBe(true); expect(text()).toContain("You need 20 iron more.");
    await card("mine", 5000); expect(id("button-build-mine").props.disabled).toBe(true); expect(text()).toContain("Upgrade the Headquarters to level 2 first.");
  });
});
