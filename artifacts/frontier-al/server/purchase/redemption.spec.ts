import { describe, it, expect } from "vitest";
import { paymentNoteNamesPlot } from "./redemption";

const note = (o: unknown) => `ASCEND:${JSON.stringify(o)}`;
const b64 = (s: string) => Buffer.from(s).toString("base64");

describe("paymentNoteNamesPlot", () => {
  it("accepts the game's purchase note in either form the chain client returns", () => {
    const text = note({ game: "FRONTIER", action: "purchase", plotId: 7 });
    expect(paymentNoteNamesPlot(b64(text), 7)).toBe(true);
    expect(paymentNoteNamesPlot(new TextEncoder().encode(text), 7)).toBe(true);
  });
  it.each([undefined, "", b64("hello"), b64(note({ action: "purchase", plotId: 8 })), b64(note({ action: "claim_ascend", plotId: 7 }))])(
    "refuses %s", (value) => expect(paymentNoteNamesPlot(value, 7)).toBe(false));
});
