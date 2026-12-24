import { describe, it, expect } from "vitest";
import { hmrClientOptions } from "./viteHmr";

describe("dev hot-reload socket", () => {
  it("local runs connect to the page's own host and port (no forced wss:443)", () => {
    expect(hmrClientOptions({})).toEqual({});
  });
  it("a hosted proxy (Replit) still sets port and protocol explicitly", () => {
    expect(hmrClientOptions({ VITE_HMR_CLIENT_PORT: "443", VITE_HMR_PROTOCOL: "wss" })).toEqual({ clientPort: 443, protocol: "wss" });
  });
  it("ignores a port that is not a number and an unknown protocol", () => {
    expect(hmrClientOptions({ VITE_HMR_CLIENT_PORT: "abc", VITE_HMR_PROTOCOL: "http" })).toEqual({});
  });
});
