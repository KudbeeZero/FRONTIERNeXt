import { beforeAll, describe, expect, it } from "vitest";
import type { CommanderAvatar } from "@shared/schema";
import { NO_COMMANDER_MESSAGE } from "@shared/personalCommander";
import { MemStorage } from "./mem";

const OFFICER_A = "8b06066e-29a4-4d31-b8bd-27c4f4cb9661";
const OFFICER_B = "15b7a2df-07e5-4a93-a105-6e7adbf47508";

function officer(id: string, name: string): CommanderAvatar {
  return { id, tier: "sentinel", name, attackBonus: 13, defenseBonus: 11, specialAbility: "Fortify", mintedAt: 1_735_000_000_000, totalKills: 7 };
}

describe("the free personal Commander (MemStorage)", () => {
  const s = new MemStorage();
  let brandNew = "", noNft = "", oneNft = "", manyNfts = "", rival = "";
  beforeAll(async () => {
    await s.initialize();
    brandNew = (await s.getOrCreatePlayerByAddress("PC_BRAND_NEW_1")).id;
    noNft = (await s.getOrCreatePlayerByAddress("PC_EXISTING_NO_NFT_1")).id;
    const one = await s.getOrCreatePlayerByAddress("PC_ONE_NFT_1"); oneNft = one.id;
    one.commanders = [officer(OFFICER_A, "Sentinel #1")]; one.commander = one.commanders[0];
    const many = await s.getOrCreatePlayerByAddress("PC_MANY_NFT_1"); manyNfts = many.id;
    many.commanders = [officer("11111111-1111-4111-8111-111111111111", "A"), officer("22222222-2222-4222-8222-222222222222", "B")]; many.commander = many.commanders[0];
    rival = (await s.getOrCreatePlayerByAddress("PC_RIVAL_1")).id;
  });

  it("starts with none; creating one is explicit, free, and happens once", async () => {
    expect(await s.getPersonalCommander(brandNew)).toBeNull();
    const first = await s.createPersonalCommander(brandNew, "Ada Voss");
    expect(first.created).toBe(true);
    expect(first.commander).toMatchObject({ name: "Ada Voss", renamedAt: null, archetype: null });
    const again = await s.createPersonalCommander(brandNew, "Someone Else");
    expect(again.created).toBe(false);
    expect(again.commander.id).toBe(first.commander.id);
    expect(again.commander.name).toBe("Ada Voss"); // a second request never overwrites or duplicates
  });

  it("can be renamed, keeping the same identity", async () => {
    const before = (await s.getPersonalCommander(brandNew))!;
    const after = await s.renamePersonalCommander(brandNew, "Ada V.");
    expect(after.id).toBe(before.id); expect(after.name).toBe("Ada V."); expect(after.renamedAt).not.toBeNull();
    await expect(s.renamePersonalCommander(noNft, "Nobody")).rejects.toThrow(/not found/i);
  });

  it("does not touch the legacy Officer data of a player who owns Commander NFTs", async () => {
    const live = (await s.getPlayer(oneNft))!; const before = JSON.stringify(live.commanders);
    await s.createPersonalCommander(oneNft, "Mara Quinn");
    expect(JSON.stringify((await s.getPlayer(oneNft))!.commanders)).toBe(before);
    expect((await s.getPlayer(oneNft))!.commanders.map((c) => c.id)).not.toContain((await s.getPersonalCommander(oneNft))!.id);
  });

  describe("DNA and doctrine", () => {
    it("Genesis for the personal Commander is explicit, created once, and private to its player", async () => {
      const mine = (await s.getPersonalCommander(brandNew))!;
      expect(await s.getCommanderGenesis(brandNew, mine.id)).toBeNull(); // nothing generated on read
      const [a, b] = await Promise.all([s.beginCommanderGenesis(brandNew, mine.id, "diplomat"), s.beginCommanderGenesis(brandNew, mine.id, "reaper")]);
      expect([a.created, b.created].filter(Boolean)).toHaveLength(1);
      expect(a.profile.dna.reduce((x, y) => x + y, 0)).toBe(500);
      expect((await s.getPersonalCommander(brandNew))!.archetype).toBe(a.profile.archetype);
      expect(JSON.stringify(await s.getPersonalCommander(brandNew))).not.toMatch(/seed|"dna"/i);
      // Another player can neither read nor start it.
      await expect(s.getCommanderGenesis(rival, mine.id)).rejects.toThrow("Commander not found");
      await expect(s.beginCommanderGenesis(rival, mine.id, "sentinel")).rejects.toThrow("Commander not found");
    });
    it("an unrelated personal Commander id is never an Officer id and vice versa", async () => {
      const aMine = (await s.getPersonalCommander(oneNft))!;
      await expect(s.getCommanderGenesis(oneNft, "99999999-9999-4999-8999-999999999999")).rejects.toThrow("Commander not found");
      await s.beginCommanderGenesis(oneNft, OFFICER_A, "sentinel");
      await s.beginCommanderGenesis(oneNft, aMine.id, "phantom");
      expect((await s.getCommanderGenesis(oneNft, OFFICER_A))!.archetype).toBe("sentinel");
      expect((await s.getCommanderGenesis(oneNft, aMine.id))!.archetype).toBe("phantom");
    });
  });

  describe("Officer transfer simulation", () => {
    it("the Officer's DNA follows the asset; the previous owner loses access; personal Commanders never move", async () => {
      const prev = oneNft, next = noNft;
      await s.createPersonalCommander(next, "Noor Hale");
      const prevPersonal = (await s.getPersonalCommander(prev))!, nextPersonal = (await s.getPersonalCommander(next))!;
      const officerDna = (await s.getCommanderGenesis(prev, OFFICER_A))!;
      // Simulate the ownership change the chain layer performs: the avatar leaves one player's list and joins another's.
      const from = (await s.getPlayer(prev))!, to = (await s.getPlayer(next))!;
      const moved = from.commanders.find((c) => c.id === OFFICER_A)!;
      from.commanders = from.commanders.filter((c) => c.id !== OFFICER_A); from.commander = from.commanders[0] as never;
      to.commanders = [...to.commanders, moved]; to.commander = moved;

      await expect(s.getCommanderGenesis(prev, OFFICER_A)).rejects.toThrow("Commander not found"); // revoked
      expect(await s.getCommanderGenesis(next, OFFICER_A)).toEqual(officerDna);                      // travels with the asset
      // Neither personal Commander (identity, doctrine, id) changed hands.
      expect((await s.getPersonalCommander(prev))!).toEqual(prevPersonal);
      expect((await s.getPersonalCommander(next))!).toEqual(nextPersonal);
      await expect(s.getCommanderGenesis(next, prevPersonal.id)).rejects.toThrow("Commander not found");
    });
  });

  describe("combat eligibility", () => {
    async function target(attackerId: string) {
      const state = await s.getGameState();
      const t = state.parcels.find((p) => p.ownerId && p.ownerId !== attackerId && !p.activeBattleId && p.biome !== "water");
      expect(t, "an attackable enemy parcel").toBeTruthy();
      return t!;
    }
    const plan = (targetParcelId: string, attackerId: string) => ({ attackerId, targetParcelId, troopsCommitted: 1, resourcesBurned: { iron: 10, fuel: 10 } });

    it("a human with no Officer and no named Commander is still refused, with a message that says how to fix it", async () => {
      const p = (await s.getPlayer(rival))!; p.iron = 500; p.fuel = 500; p.crystal = 50;
      await expect(s.deployAttack(plan((await target(rival)).id, rival))).rejects.toThrow(NO_COMMANDER_MESSAGE);
    });

    it("a free player with a named Commander can attack — and gets no bonus and only one concurrent attack", async () => {
      const id = brandNew; const p = (await s.getPlayer(id))!; p.iron = 500; p.fuel = 500; p.crystal = 50;
      const t1 = await target(id);
      const battle = await s.deployAttack(plan(t1.id, id));
      expect(battle.attackerId).toBe(id);
      expect(battle.commanderId ?? null).toBeNull();
      const t2 = (await s.getGameState()).parcels.find((x) => x.ownerId && x.ownerId !== id && !x.activeBattleId && x.biome !== "water" && x.id !== t1.id)!;
      await expect(s.deployAttack(plan(t2.id, id))).rejects.toThrow(/Attack limit reached/);
    });

    it("costs are still charged for a free player's attack", async () => {
      const id = noNft; const p = (await s.getPlayer(id))!; p.iron = 500; p.fuel = 500; p.crystal = 50;
      const ironBefore = p.iron; await s.deployAttack(plan((await target(id)).id, id));
      expect((await s.getPlayer(id))!.iron).toBeLessThan(ironBefore);
    });

    it("an Officer owner is unchanged: no personal Commander needed, tier cap applies", async () => {
      const p = (await s.getPlayer(manyNfts))!; p.iron = 500; p.fuel = 500; p.crystal = 50;
      expect(await s.getPersonalCommander(manyNfts)).toBeNull();
      const battle = await s.deployAttack(plan((await target(manyNfts)).id, manyNfts));
      expect(battle.attackerId).toBe(manyNfts);
    });
  });
});
