import { expect, it } from "vitest";
import type { LandParcel } from "@shared/schema";
import { plotIndex, plotLookup } from "./plotIndex";
const plot = (id: string, ownerId: string | null) => ({ id, ownerId }) as LandParcel;
const all = [plot("a", "me"), plot("b", null), plot("c", "them"), plot("d", "me")];

it("finds what a search through the list finds", () => {
  const plots = plotIndex(all, "me");
  for (const id of ["a", "b", "c", "d", "none"]) expect(plots.get(id)).toBe(all.find((p) => p.id === id) ?? null);
  expect(plots.own).toEqual(all.filter((p) => p.ownerId === "me"));
});
it("gives nobody the plots without an owner, and copes before the world has arrived", () => {
  expect(plotIndex(all, null).own).toEqual([]); expect(plotIndex(all, undefined).own).toEqual([]);
  expect(plotIndex(undefined, "me").own).toEqual([]); expect(plotIndex(undefined, "me").get("a")).toBeNull(); expect(plotIndex(all, "me").get(null)).toBeNull();
});
it("is made once for each world update, and never answers from an earlier one", () => {
  const before = [{ id: "a", plotId: 1, ownerId: "me" }, { id: "b", plotId: 2, ownerId: null as string | null }];
  expect(plotLookup(before)).toBe(plotLookup(before)); expect(plotLookup(before).byPlotId.get(2)).toBe(before[1]);
  const after = [before[0], { ...before[1], ownerId: "them" }];
  expect(plotLookup(after).byId.get("b")!.ownerId).toBe("them"); expect(plotLookup(before).byId.get("b")!.ownerId).toBeNull();
});
