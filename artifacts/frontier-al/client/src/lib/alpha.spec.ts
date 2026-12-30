import { afterEach, describe, expect, it, vi } from "vitest";
import { closedInAlpha } from "./alpha";

afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); });

describe("pages in the private alpha", () => {
  it.each(["/mission-control", "/Mission-Control/", "/voices", "/lab/continuum", "/testnet", "/landing", "/info/economics"])("%s is closed", (p) => expect(closedInAlpha(p)).toBe(true));
  it.each(["/", "/game", "/battles", "/armory", "/soundtrack", "/university", "/privacy-policy", "/admin", "/information"])("%s is open", (p) => expect(closedInAlpha(p)).toBe(false));
});

describe("wording", () => {
  const load = async (alpha: string) => { vi.resetModules(); vi.stubEnv("VITE_ALPHA_MODE", alpha); return import("./purchaseMode"); };
  const free = { free: true, network: "testnet" };
  it("never mentions ALGO to a tester", async () => {
    const m = await load("true");
    expect(m.purchaseButtonLabel(2, free)).toBe("Claim for free");
    expect(m.purchaseNote(free)).not.toMatch(/ALGO/);
  });
  it("stays as it was everywhere else", async () => {
    const m = await load("");
    expect(m.purchaseButtonLabel(2, free)).toBe("Claim free (test mode)");
    expect(m.purchaseNote(free)).toBe("Simulated purchase: no ALGO is paid.");
  });
});
