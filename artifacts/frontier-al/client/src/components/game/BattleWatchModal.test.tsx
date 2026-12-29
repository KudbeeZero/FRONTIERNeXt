import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { Battle, LandParcel, Player } from "@shared/schema";
import { BattleWatchModal } from "./BattleWatchModal";

// The dialog renders through a portal, which static markup cannot show.
vi.mock("@/components/ui/dialog", () => {
  const Pass = ({ children }: { children?: React.ReactNode }) => <div>{children}</div>;
  return { Dialog: Pass, DialogContent: Pass, DialogHeader: Pass, DialogTitle: Pass };
});

// The server read is not under test here.
vi.mock("@/lib/battlefront/useBriefing", () => ({ useBattleBriefing: () => ({ data: null, isError: false }) }));

// Most of the way through a running battle, when the old feed had printed several invented lines.
const battle = {
  id: "battle-1", attackerId: "a", defenderId: "d", targetParcelId: "plot-uuid", status: "pending",
  startTs: Date.now() - 540_000, resolveTs: Date.now() + 60_000, attackerPower: 62.4, defenderPower: 48.1,
  troopsCommitted: 3, resourcesBurned: { iron: 90, fuel: 60 }, crystalBurned: 0,
} as unknown as Battle;
const players = [{ id: "a", name: "Ada" }, { id: "d", name: "Bo" }] as unknown as Player[];
const parcel = { id: "plot-uuid", plotId: 412, biome: "forest", lat: 0, lng: 0, improvements: [{ type: "turret", level: 2 }] } as unknown as LandParcel;

const html = () => renderToStaticMarkup(<BattleWatchModal open onOpenChange={() => {}} battle={battle} players={players} targetParcel={parcel} />);

describe("watching a running battle", () => {
  it("reports no event the server never sent", () => {
    expect(html()).not.toMatch(/turret grid|turrets track|artillery|losses|reinforcements|casualties|breach|ambush|canopy|drone|strike team/i);
  });
  it("shows what is known: the plot, what was committed, and that the result is not known yet", () => {
    const page = html();
    expect(page).toContain("#412");
    expect(page).toContain("3 troops");
    expect(page).toContain("90 iron · 60 fuel");
    expect(page).toContain("fixed at launch");
    expect(page).not.toMatch(/BREAKTHROUGH|DEFENCE HELD|Victory|Defeat/);
  });
});
