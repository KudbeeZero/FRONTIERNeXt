/** The subplots of one divided plot, under the same key as the land sheet's grid, so a purchase there shows here too. */
import { useQuery } from "@tanstack/react-query";
import type { SubParcel } from "@shared/schema";

const NONE: SubParcel[] = [];
const inOrder = (d: { subParcels?: SubParcel[] } | undefined) => (d?.subParcels?.length ? [...d.subParcels].sort((a, b) => a.subIndex - b.subIndex) : NONE);
export function useSubplots(plotId: number | null | undefined, divided: boolean): SubParcel[] {
  return useQuery<{ subParcels?: SubParcel[] }, Error, SubParcel[]>({ queryKey: [`/api/plots/${plotId}/sub-parcels`], enabled: divided && plotId != null, select: inOrder }).data ?? NONE;
}
