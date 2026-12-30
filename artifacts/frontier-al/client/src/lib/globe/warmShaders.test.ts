import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { warmShaders } from "./warmShaders";
const scene = {} as never;
type Fake = { currentProgram?: { isReady(): boolean } };
const renderer = (fakes: Fake[]) => ({ compile: () => new Set(fakes), properties: { get: (m: unknown) => m as Fake } });
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });
it("waits until every program is ready", async () => {
  let ready = false; const seen = vi.fn();
  void warmShaders(renderer([{ currentProgram: { isReady: () => true } }, { currentProgram: { isReady: () => ready } }]), scene, scene).then(seen);
  await vi.advanceTimersByTimeAsync(500); expect(seen).not.toHaveBeenCalled();
  ready = true; await vi.advanceTimersByTimeAsync(20); expect(seen).toHaveBeenCalled();
});
it("does not wait for a material that was replaced meanwhile", async () => {
  const gone: Fake = { currentProgram: { isReady: () => false } }, seen = vi.fn();
  void warmShaders(renderer([gone]), scene, scene).then(seen);
  await vi.advanceTimersByTimeAsync(50); expect(seen).not.toHaveBeenCalled();
  delete gone.currentProgram; await vi.advanceTimersByTimeAsync(20); expect(seen).toHaveBeenCalled();
});
it("lets the planet be drawn when preparing fails or never ends", async () => {
  await warmShaders({ ...renderer([]), compile: () => { throw new Error("lost"); } }, scene, scene);
  await warmShaders(renderer([{ currentProgram: { isReady: () => { throw new Error("lost"); } } }]), scene, scene);
  const seen = vi.fn(); void warmShaders(renderer([{ currentProgram: { isReady: () => false } }]), scene, scene).then(seen);
  await vi.advanceTimersByTimeAsync(5_990); expect(seen).not.toHaveBeenCalled(); await vi.advanceTimersByTimeAsync(20); expect(seen).toHaveBeenCalled();
});
