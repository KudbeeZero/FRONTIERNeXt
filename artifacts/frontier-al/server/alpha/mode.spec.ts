import { describe, expect, it } from "vitest";
import { accessFor, alphaErrors, isAlpha, isAlphaPlayer } from "./mode";
import { devToolsEnabled, environmentErrors, starterEnabled } from "../config/environment";
import { computeFreePurchases } from "@shared/economy-config";
import { isRealVerifiedWallet } from "../security";

const good = { ALPHA_MODE: "true", NODE_ENV: "production", ALGORAND_NETWORK: "testnet", FREE_PURCHASES: "true", SESSION_SECRET: "s".repeat(64), ADMIN_KEY: "a".repeat(64) };
const player = `ALPHA-${"0a".repeat(12)}`;

describe("private alpha: configuration", () => {
  it("is off unless exactly true, and then changes nothing", () => {
    for (const v of [undefined, "", "false", "1", "TRUE"]) expect(isAlpha({ ALPHA_MODE: v })).toBe(false);
    expect(alphaErrors({ DEV_LOGIN_ENABLED: "true" })).toEqual([]);
    expect(isAlphaPlayer(player, {})).toBe(false);
    expect(starterEnabled({ NODE_ENV: "production", ALGORAND_NETWORK: "testnet" })).toBe(false);
  });
  it("starts with a clean configuration, with starter land and without developer tools", () => {
    expect(environmentErrors(good)).toEqual([]);
    expect(starterEnabled(good)).toBe(true);
    expect(devToolsEnabled(good)).toBe(false);
  });
  it.each([
    ["MainNet", { ALGORAND_NETWORK: "mainnet" }], ["developer sign-in", { DEV_LOGIN_ENABLED: "true" }], ["local tools", { APP_ENV: "local" }], ["no sign-in", { WALLET_AUTH_REQUIRED: "false" }],
    ["paid purchases", { FREE_PURCHASES: "false" }], ["production economy", { ECONOMY_MODE: "production" }], ["atomic purchase", { ATOMIC_PURCHASE: "true" }], ["weak session secret", { SESSION_SECRET: "short" }],
    ["no administration key", { ADMIN_KEY: "" }], ["a blockchain key", { ALGORAND_ADMIN_MNEMONIC: "x" }], ["the hosting key", { FLY_API_TOKEN: "x" }], ["the voice key", { ELEVENLABS_API_KEY: "x" }],
  ])("refuses to start with: %s", (_name, change) => { expect(environmentErrors({ ...good, ...change }).length).toBeGreaterThan(0); });
  it("never repeats a secret in its messages", () => { expect(alphaErrors({ ...good, ALGORAND_ADMIN_MNEMONIC: "very secret words", ADMIN_KEY: "tiny-key" }).join()).not.toMatch(/very secret|tiny-key/); });
  it("a tester is never a wallet, and free purchases stay impossible on MainNet", () => {
    expect(isAlphaPlayer(player, good)).toBe(true);
    expect(isRealVerifiedWallet(player)).toBe(false);
    for (const a of ["ALPHA-1", "AI_KRONOS", "", null, player.toUpperCase()]) expect(isAlphaPlayer(a, good)).toBe(false);
    expect(computeFreePurchases({ requested: true, economyMode: "testing", network: "mainnet" })).toBe(false);
  });
});

describe("private alpha: what a path needs", () => {
  it.each([
    ["/", "open"], ["/game", "open"], ["/health", "open"], ["/assets/a.js", "open"], ["/nft/images/commander/reaper", "open"], ["/api/alpha/status", "open"], ["/api/alpha/join", "open"], ["/api/auth/logout", "open"],
    ["/api/alpha/admin/invites", "admin"], ["/API/Alpha/ADMIN/overview", "admin"], ["/api//alpha//admin/overview", "admin"], ["/api/admin/status", "admin"], ["/api/admin/season/start", "admin"],
    ["/api/dev/quick-auth", "closed"], ["/api/dev/tools/grant", "closed"], ["/api/dev/continuum/run", "closed"], ["/api/auth/nonce", "closed"], ["/api/auth/verify", "closed"], ["/api/markets", "closed"], ["/api/markets/x/bet", "closed"],
    ["/api/game/reset", "closed"], ["/api/game//Reset/", "closed"], ["/api/testnet/progress", "closed"], ["/api/waitlist/join", "closed"], ["/api/nft/deliver/7", "closed"], ["/api/nft/deliver-commander/7", "closed"], ["/nft/metadata/7", "closed"], ["/faction/KRONOS", "closed"],
    ["/api/game/state", "player"], ["/API/game/state", "player"], ["/api/actions/purchase", "player"], ["/api/trade/orders", "player"], ["/api/auth/me", "player"], ["/api/anything-new", "player"], ["/api", "player"],
  ])("%s: %s", (path, need) => { expect(accessFor(path)).toBe(need); });
});
