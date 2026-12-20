import { describe, expect, it, vi } from "vitest";
import { MINE_COOLDOWN_MS, type GameState } from "@shared/schema";
import {
  applyMineYieldToGameState,
  effectiveMineCooldownMs,
  mineCooldownRemainingMs,
  runTrackedMiningRequest,
} from "./mining";

describe("mining cooldown", () => {
  it("applies the AI Lab reduction with the server's 60-second minimum", () => {
    expect(effectiveMineCooldownMs([])).toBe(MINE_COOLDOWN_MS);
    expect(effectiveMineCooldownMs([{ type: "ai_lab", level: 1 }])).toBe(MINE_COOLDOWN_MS - 30_000);
    expect(effectiveMineCooldownMs([{ type: "ai_lab", level: 3 }])).toBe(MINE_COOLDOWN_MS - 90_000);
  });

  it("uses the reduced cooldown when calculating readiness", () => {
    const now = 1_000_000;
    const parcel = { lastMineTs: now - 275_000, improvements: [{ type: "ai_lab", level: 1 }] };
    expect(mineCooldownRemainingMs(parcel, now)).toBe(0);
  });
});

describe("mine result cache updates", () => {
  it("adds extracted yield to parcel storage while leaving collected player resources unchanged", () => {
    const state = {
      parcels: [{ id: "plot-a", ironStored: 4, fuelStored: 2, crystalStored: 1 }],
      players: [{ id: "player-a", iron: 10, fuel: 5, crystal: 3 }],
    } as unknown as GameState;

    const updated = applyMineYieldToGameState(
      state,
      { playerId: "player-a", parcelId: "plot-a" },
      { iron: 6, fuel: 3, crystal: 2 },
    )!;

    expect(updated.parcels[0]).toMatchObject({ ironStored: 10, fuelStored: 5, crystalStored: 3 });
    expect(updated.players[0]).toMatchObject({ iron: 10, fuel: 5, crystal: 3 });
  });
});

describe("tracked mining requests", () => {
  it("keeps concurrent parcels independent and blocks a duplicate request for the same parcel", async () => {
    const active = new Set<string>();
    const onChange = vi.fn();
    let finishFirst!: (value: string) => void;
    let finishSecond!: (value: string) => void;
    const first = runTrackedMiningRequest(
      "plot-a", active, onChange, () => new Promise<string>((resolve) => { finishFirst = resolve; }),
    );
    const second = runTrackedMiningRequest(
      "plot-b", active, onChange, () => new Promise<string>((resolve) => { finishSecond = resolve; }),
    );
    const duplicateOperation = vi.fn(async () => "duplicate");
    const duplicate = await runTrackedMiningRequest("plot-a", active, onChange, duplicateOperation);

    expect(duplicate).toEqual({ started: false });
    expect(duplicateOperation).not.toHaveBeenCalled();
    expect(active).toEqual(new Set(["plot-a", "plot-b"]));

    finishSecond("second");
    await expect(second).resolves.toEqual({ started: true, value: "second" });
    expect(active).toEqual(new Set(["plot-a"]));

    finishFirst("first");
    await expect(first).resolves.toEqual({ started: true, value: "first" });
    expect(active).toEqual(new Set());
  });

  it("clears the in-flight state after a failed request so the parcel can be retried", async () => {
    const active = new Set<string>();
    const onChange = vi.fn();

    await expect(runTrackedMiningRequest("plot-a", active, onChange, async () => { throw new Error("offline"); }))
      .rejects.toThrow("offline");

    expect(active).toEqual(new Set());
  });
});
