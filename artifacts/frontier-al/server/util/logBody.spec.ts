import { describe, it, expect } from "vitest";
import { summarizeBody } from "./logBody";

describe("summarizeBody", () => {
  it("never writes a session token or mnemonic to the log", () => {
    const line = summarizeBody({ success: true, token: "abc.def", nested: { mnemonic: "one two", sessionToken: "xyz" } });
    expect(line).not.toMatch(/abc\.def|one two|xyz/);
    expect(line).toContain('"success":true');
  });

  it("keeps a whole game state to one short line", () => {
    const line = summarizeBody({ parcels: Array.from({ length: 21000 }, (_, i) => ({ id: i })) });
    expect(line.length).toBeLessThan(400);
    expect(line).toMatch(/chars\)$/);
  });

  it("leaves a small answer as it is", () => {
    expect(summarizeBody({ ready: true })).toBe('{"ready":true}');
  });
});
