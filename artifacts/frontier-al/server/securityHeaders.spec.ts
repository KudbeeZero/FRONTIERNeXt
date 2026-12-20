import express from "express";
import { afterEach, describe, expect, it } from "vitest";
import { createSecurityHeaders } from "./securityHeaders";

describe("security headers", () => {
  let server: ReturnType<ReturnType<typeof express>["listen"]> | null = null;

  afterEach(async () => {
    if (!server) return;
    await new Promise<void>((resolve, reject) => {
      server!.close((error) => error ? reject(error) : resolve());
    });
    server = null;
  });

  it("keeps the opener reference required for wallet extension popups", async () => {
    const app = express();
    app.use(createSecurityHeaders(false));
    app.get("/", (_req, res) => res.sendStatus(204));
    server = app.listen(0, "127.0.0.1");
    await new Promise<void>((resolve) => server!.once("listening", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Test server did not bind a TCP port");

    const response = await fetch(`http://127.0.0.1:${address.port}/`);
    expect(response.headers.get("cross-origin-opener-policy")).toBe("same-origin-allow-popups");
    const policy = response.headers.get("content-security-policy");
    expect(policy).toContain("default-src 'self'");
    expect(policy).toContain("upgrade-insecure-requests");
    expect(policy).not.toContain("'unsafe-eval'");
  });

  it("keeps a relaxed content security policy active during local development", async () => {
    const app = express();
    app.use(createSecurityHeaders(true));
    app.get("/", (_req, res) => res.sendStatus(204));
    server = app.listen(0, "127.0.0.1");
    await new Promise<void>((resolve) => server!.once("listening", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Test server did not bind a TCP port");

    const response = await fetch(`http://127.0.0.1:${address.port}/`);
    const policy = response.headers.get("content-security-policy");
    expect(policy).toContain("default-src 'self'");
    expect(policy).toContain("'unsafe-inline'");
    expect(policy).toContain("'unsafe-eval'");
    expect(policy).toContain("ws:");
  });
});
