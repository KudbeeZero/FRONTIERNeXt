import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import TestRenderer, { act } from "react-test-renderer";

const cleared: string[] = [];
vi.mock("@react-three/fiber", () => ({ useLoader: { clear: (_: unknown, url: string) => cleared.push(url) } }));
import { PlanetGuard } from "./PlanetGuard";

let fault: string | null, online: (() => void)[];
const Planet = () => { if (fault) throw new Error(fault); return <i>planet</i>; };
const texture = "Could not load /textures/planets/ascendancy/ground_detail.svg: undefined";
const text = (r: TestRenderer.ReactTestRenderer) => JSON.stringify(r.toJSON());

describe("a planet whose pictures do not arrive", () => {
  beforeEach(() => {
    vi.useFakeTimers(); fault = texture; online = []; cleared.length = 0;
    vi.stubGlobal("window", { addEventListener: (_: string, f: () => void) => online.push(f), removeEventListener: (_: string, f: () => void) => { online = online.filter((x) => x !== f); } });
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
  const mount = async () => { let r!: TestRenderer.ReactTestRenderer; await act(async () => { r = TestRenderer.create(<div>raid alert<PlanetGuard><Planet /></PlanetGuard></div>); }); return r; };

  it("leaves the rest of the game standing", async () => {
    const r = await mount();
    expect(text(r)).toContain("raid alert");
    expect(text(r)).not.toContain("planet</i>");
    expect(r.root.findAll((n) => n.props["data-testid"] === "planet-unavailable").length).toBeGreaterThan(0);
  });
  it("asks for the missing picture again when the network returns", async () => {
    const r = await mount();
    fault = null;
    await act(async () => { online.forEach((f) => f()); });
    expect(cleared).toEqual(["/textures/planets/ascendancy/ground_detail.svg"]);
    expect(r.root.findAllByType("i")).toHaveLength(1);
  });
  it("also tries by itself after a while", async () => {
    const r = await mount();
    fault = null;
    await act(async () => { await vi.advanceTimersByTimeAsync(5_000); });
    expect(r.root.findAllByType("i")).toHaveLength(1);
  });
  it("leaves every other error to the page, which explains it", async () => {
    fault = "Error creating WebGL context.";
    await expect(mount()).rejects.toThrow("WebGL");
  });
});
