// The Inventory and the top bar show the same stores. After a collection the Inventory used to lag behind on iron, fuel and crystal.
import { expect, it } from "vitest";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { InventoryPanel } from "./InventoryPanel";

const player = { id: "me", iron: 90, fuel: 80, crystal: 50, ascend: 0, ownedParcels: [] } as any;
const show = async (stores: any) => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  let view!: ReactTestRenderer;
  await act(async () => { view = create(createElement(InventoryPanel, { player, parcels: [], stores, onCollectAll() {}, onSelectParcel() {}, isCollecting: false })); });
  const read = (name: string) => view.root.findAll((n) => n.type === "span" && n.props["data-testid"] === `text-wallet-${name}`)[0].children.join("");
  const held = ["iron", "fuel", "crystal"].map(read);
  await act(async () => { view.unmount(); });
  return held;
};

it("shows the stores the top bar shows, in whole units", async () => {
  expect(await show({ iron: 91.7, fuel: 85, crystal: 51, food: 0, research: 0 })).toEqual(["91", "85", "51"]);
});

it("falls back to the player's own totals until the stores have loaded", async () => {
  expect(await show(null)).toEqual(["90", "80", "50"]);
});
