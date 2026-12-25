/** The dev server listens on the network and its proxy rewrites Host, so it must repeat the lab's "this machine only" check. */
import type { IncomingMessage } from "node:http";
import type { ProxyOptions } from "vite";
import { describe, expect, it } from "vitest";
import config from "../../vite.config";

const entry = (config as { server: { proxy: Record<string, ProxyOptions> } }).server.proxy["/api/dev/continuum"];
const ask = (remoteAddress: string | undefined, headers: Record<string, string>) =>
  entry.bypass?.({ url: "/api/dev/continuum/runs", headers, socket: { remoteAddress } } as unknown as IncomingMessage, undefined, entry);

describe("Continuum Lab dev proxy", () => {
  it("passes a request from this machine on to the lab", () => {
    for (const a of ["127.0.0.1", "::1", "::ffff:127.0.0.1"]) expect(ask(a, { host: "localhost:3000" })).toBeUndefined();
    expect(ask("127.0.0.1", { host: "127.0.0.1:3013", origin: "http://127.0.0.1:3013" })).toBeUndefined();
  });
  it("answers 404 to another machine, whatever Host it claims", () => {
    for (const a of ["192.168.1.20", "::ffff:10.0.0.7", "fe80::1", undefined]) expect(ask(a, { host: "localhost:3000" })).toBe(false);
    expect(ask("192.168.1.20", { host: "localhost", "x-forwarded-for": "127.0.0.1" })).toBe(false);
  });
  it("answers 404 when a foreign page or name reaches this machine", () => {
    expect(ask("127.0.0.1", { host: "evil.example" })).toBe(false);
    expect(ask("127.0.0.1", { host: "localhost:3000", origin: "https://evil.example" })).toBe(false);
  });
});
