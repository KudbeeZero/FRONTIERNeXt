import { describe, expect, it } from "vitest";
import type { Battle } from "@shared/schema";
import { recentBattles } from "./recentBattles";

const battle = (id: string, resolveTs: number, status = "resolved") => ({ id, resolveTs, status }) as Battle;

describe("the recent battles list", () => {
  it("shows the battles that ended last, newest first, whatever order the server sent", () => {
    const sent = [battle("oldest", 1), battle("c", 30), battle("running", 99, "pending"), battle("a", 50), battle("b", 40)];
    expect(recentBattles(sent, 3).map((b) => b.id)).toEqual(["a", "b", "c"]);
    expect(sent[0].id).toBe("oldest");
  });
});
