// A tab left open while the game was rebuilt asked for a page file that no longer exists and showed
// "Something went wrong" (reproduced 2026-12-28, FRONTIER_EVIDENCE command-20261228/stale.cjs).
import { describe, expect, it, vi } from "vitest";
import { isMissingPart, loadPart, type PartWorld , lostPicture, type PictureWorld } from "./missingPart";

const gone = () => Promise.reject(new TypeError("Failed to fetch dynamically imported module: http://x/assets/soundtrack-old.js"));
const world = (o: Partial<PartWorld> = {}): PartWorld & { reload: ReturnType<typeof vi.fn> } => {
  let last = 0;
  return { now: () => 1_000_000, wait: async () => {}, serverAnswers: async () => true, lastReload: () => last, noteReload: (t: number) => { last = t; return true; }, reload: vi.fn(), ...o } as never;
};
const settled = async (p: Promise<unknown>) => Promise.race([p.then(() => "loaded", (e: Error) => e.message), new Promise((r) => setTimeout(() => r("waiting"), 20))]);

describe("a part of the game that is not there any more", () => {
  it("recognises how the browsers say it", () => {
    for (const m of ["Failed to fetch dynamically imported module: http://x/a.js", "error loading dynamically imported module", "Importing a module script failed.", "Unable to preload CSS for /assets/a.css"]) expect(isMissingPart(m), m).toBe(true);
    expect(isMissingPart("Cannot read properties of undefined")).toBe(false);
    expect(isMissingPart(null)).toBe(false);
  });
  it("tries once more before anything else", async () => {
    const w = world(), load = vi.fn().mockImplementationOnce(gone).mockResolvedValueOnce({ default: "page" });
    await expect(loadPart(load, w)).resolves.toEqual({ default: "page" });
    expect(w.reload).not.toHaveBeenCalled();
  });
  it("loads the new version of the game when the old file is gone, and shows no error meanwhile", async () => {
    const w = world();
    expect(await settled(loadPart(gone, w))).toBe("waiting");
    expect(w.reload).toHaveBeenCalledTimes(1);
  });
  it("never reloads twice in a row: then it says so", async () => {
    const w = world({ lastReload: () => 1_000_000 - 5_000 });
    expect(await settled(loadPart(gone, w))).toMatch(/dynamically imported/);
    expect(w.reload).not.toHaveBeenCalled();
  });
  it("does not throw the page away while the game cannot be reached", async () => {
    const w = world({ serverAnswers: async () => false });
    expect(await settled(loadPart(gone, w))).toMatch(/dynamically imported/);
    expect(w.reload).not.toHaveBeenCalled();
  });
  it("does not reload when it cannot remember that it did", async () => {
    const w = world({ noteReload: () => false });
    expect(await settled(loadPart(gone, w))).toMatch(/dynamically imported/);
    expect(w.reload).not.toHaveBeenCalled();
  });
  it("leaves a real mistake in the code alone", async () => {
    const w = world(), load = vi.fn(() => Promise.reject(new Error("x is not a function")));
    expect(await settled(loadPart(load, w))).toBe("x is not a function");
    expect(load).toHaveBeenCalledTimes(1);
  });
});

describe("a picture from before an update", () => {
  const world = (over: Partial<PictureWorld> = {}) => ({ now: () => 100_000, gone: async () => true, serverAnswers: async () => true, lastReload: () => 0, noteReload: () => true, reload: vi.fn(), ...over });
  it("brings the new version when the file is no longer there", async () => {
    const w = world(); await lostPicture("http://x/assets/commander-a-OLD.webp", w); expect(w.reload).toHaveBeenCalledTimes(1);
  });
  it.each([["another picture", "http://x/images/a.png", {}], ["a file that is still there", "http://x/assets/a.webp", { gone: async () => false }], ["no server", "http://x/assets/a.webp", { serverAnswers: async () => false }], ["just reloaded", "http://x/assets/a.webp", { lastReload: () => 90_000 }]] as const)("leaves the page alone for %s", async (_n, src, over) => {
    const w = world(over as Partial<PictureWorld>); await lostPicture(src, w); expect(w.reload).not.toHaveBeenCalled();
  });
});
