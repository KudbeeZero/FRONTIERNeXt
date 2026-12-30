import { describe, expect, it } from "vitest";
import { BattleTheatre, type BattleTheatreProps } from "./BattleTheatre";

describe("the theatre for one battle", () => {
  it("starts over for another battle, so playback waits for that battle's own first picture", () => {
    const shown = (id: string) => BattleTheatre({ battle: { id } } as BattleTheatreProps);
    expect(shown("one").key).toBe("one");
    expect(shown("two").key).toBe("two");
  });
});
