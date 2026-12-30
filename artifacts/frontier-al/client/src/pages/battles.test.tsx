import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import TestRenderer, { act } from "react-test-renderer";
import { onlineManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import BattlesPage from "./battles";

vi.mock("@/lib/queryClient", () => ({ resolveApiUrl: (u: string) => u, sessionHeaders: () => ({}) }));
vi.mock("wouter", () => ({ Link: (p: { children?: React.ReactNode }) => <a>{p.children}</a> }));

const battle = (attackerName: string) => ({
  id: attackerName, attackerName, defenderName: "Holder", plotId: 1, biome: "plains", outcome: "attacker_wins",
  attackerPower: 10, defenderPower: 5, randFactor: 0, pillagedIron: 0, pillagedFuel: 0, pillagedCrystal: 0,
  resolvedAt: 0, startTs: 0, resolveTs: 0,
});
const page = (names: string[], total = names.length) => ({ battles: names.map(battle), total, hasMore: false });
const reply = (body: unknown, status = 200) => ({ ok: status < 300, status, json: async () => body });

type Answer = (query: URLSearchParams) => unknown;
let answer: Answer;
let asked: URLSearchParams[];
let root: TestRenderer.ReactTestRenderer;

beforeEach(() => {
  asked = [];
  answer = () => reply(page(["Ada"]));
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    if (!url.startsWith("/api/battles/history")) return reply(url.includes("leaderboard") ? { players: [] } : []);
    const query = new URLSearchParams(url.split("?")[1]);
    asked.push(query);
    return answer(query);
  }));
});
afterEach(() => { act(() => root.unmount()); vi.unstubAllGlobals(); });

const settle = async () => { for (let i = 0; i < 4; i++) await act(async () => { await new Promise((f) => setTimeout(f, 0)); }); };
const render = async () => {
  const client = new QueryClient();
  await act(async () => { root = TestRenderer.create(<QueryClientProvider client={client}><BattlesPage /></QueryClientProvider>); });
  await settle();
};
const text = (n: TestRenderer.ReactTestInstance): string => n.children.map((c) => (typeof c === "string" ? c : text(c))).join("");
const shown = () => text(root.root);
const button = (label: string) => root.root.findAll((n) => n.type === "button").find((b) => text(b) === label);
const press = async (label: string) => {
  const b = button(label);
  if (!b) throw new Error(`no button ${label}`);
  await act(async () => { b.props.onClick(); });
  await settle();
};
const type = async (value: string) => {
  await act(async () => { root.root.findByType("input").props.onChange({ target: { value } }); });
  await settle();
};
const last = () => Object.fromEntries(asked[asked.length - 1]);

describe("asking for battle history", () => {
  it("sends one value per filter, trimmed, with whole-number paging", async () => {
    answer = () => reply(page(["Ada"], 45));
    await render();
    expect(last()).toEqual({ limit: "20", offset: "0" });
    await press("→");
    expect(last()).toEqual({ limit: "20", offset: "20" });
    await press("Victories");
    await type("  a&player=b  ");
    expect(last()).toEqual({ limit: "20", offset: "0", outcome: "attacker_wins", player: "a&player=b" });
    expect(asked[asked.length - 1].getAll("player")).toHaveLength(1);
  });
});

describe("a failed request", () => {
  it("says why and offers a retry with the same filters, without showing old rows or an empty result", async () => {
    await render();
    answer = () => reply({ error: "History is unavailable" }, 500);
    await press("Defenses");
    expect(shown()).toContain("History is unavailable");
    expect(shown()).not.toContain("Ada");
    expect(shown()).not.toContain("No battles found");
    expect(shown()).not.toContain("total battles");
    answer = () => reply(page(["Bea"]));
    await press("Try again");
    expect(last()).toEqual({ limit: "20", offset: "0", outcome: "defender_wins" });
    expect(shown()).toContain("Bea");
    expect(shown()).not.toContain("History is unavailable");
  });

  it("reports an offline browser as a failure, not as an empty history", async () => {
    answer = () => { throw new TypeError("Failed to fetch"); };
    onlineManager.setOnline(false);
    try {
      await render();
      expect(shown()).not.toContain("No battles found");
      expect(shown()).toContain("Could not reach the server");
      expect(button("Try again")).toBeTruthy();
    } finally {
      onlineManager.setOnline(true);
    }
  });

  it.each([
    ["no connection", () => { throw new TypeError("Failed to fetch"); }, "Could not reach the server"],
    ["a gateway page", () => ({ ok: false, status: 502, json: async () => { throw new SyntaxError("<html>"); } }), "The server answered 502"],
    ["an answer of the wrong shape", () => reply({ error: "?" }), "could not be read"],
  ])("explains %s", async (_name, respond, message) => {
    answer = respond;
    await render();
    expect(shown()).toContain(message);
    expect(button("Try again")).toBeTruthy();
  });
});

const reconnect = async () => {
  await act(async () => { onlineManager.setOnline(false); onlineManager.setOnline(true); });
  await settle();
};

describe("an empty history", () => {
  it("says there are no battles only when the server said so", async () => {
    answer = () => reply(page([]));
    await render();
    expect(shown()).toContain("No battles found");
    expect(button("Try again")).toBeUndefined();
  });
});

describe("a connection that comes back", () => {
  it("loads the history without being asked", async () => {
    answer = () => { throw new TypeError("Failed to fetch"); };
    onlineManager.setOnline(false);
    await render();
    answer = () => reply(page(["Ada"]));
    await act(async () => { onlineManager.setOnline(true); });
    await settle();
    expect(shown()).toContain("Ada");
  });

  it("keeps the rows already on screen when refreshing them fails, and says so", async () => {
    await render();
    answer = () => { throw new TypeError("Failed to fetch"); };
    await reconnect();
    expect(shown()).toContain("Ada");
    expect(shown()).toContain("Could not reach the server");
    answer = () => reply(page(["Bea"]));
    await press("Try again");
    expect(shown()).toContain("Bea");
    expect(shown()).not.toContain("Could not reach the server");
  });
});

describe("answers out of order", () => {
  it("never lets an older search replace a newer one", async () => {
    let finishOld!: (value: unknown) => void;
    await render();
    answer = (q) => (q.get("player") === "o" ? new Promise((f) => { finishOld = f; }) : reply(page(["Newest"])));
    await type("o");
    await type("ol");
    await act(async () => { finishOld(reply(page(["Stale"]))); });
    await settle();
    expect(shown()).toContain("Newest");
    expect(shown()).not.toContain("Stale");
  });
});

describe("a history that got shorter", () => {
  it("moves back to the last page that exists", async () => {
    answer = () => reply(page(["Ada"], 45));
    await render();
    await press("→");
    answer = (q) => reply(q.get("offset") === "0" ? page(["First"], 5) : page([], 5));
    await press("→");
    expect(last().offset).toBe("0");
    expect(shown()).toContain("First");
  });
});
