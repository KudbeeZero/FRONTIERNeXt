/**
 * server/nftImages.ts
 *
 * Where the faction and weapon NFT records say their pictures are. Each path
 * must be a real file under client/public (checked by nftImages.spec.ts).
 */
import type { WeaponCategory } from "@shared/weapons";

export const factionImagePath = (factionName: string): string =>
  `/faction/images/${encodeURIComponent(factionName)}.png`;

export const weaponImagePath = (category: WeaponCategory): string =>
  `/images/weapons/${category}.png`;
