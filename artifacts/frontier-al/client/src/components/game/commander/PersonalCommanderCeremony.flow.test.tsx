// Welcome → name → doctrine → confirm. Nothing is saved before the player confirms.
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ARCHETYPES } from "@shared/commanderGenesisCatalog";
import { DOCTRINES, doctrineLeanings } from "@shared/doctrines";
import { PersonalCommanderCeremony } from "./PersonalCommanderCeremony";

vi.mock("@/components/ui/dialog", () => {
  const pass = ({ children }: { children?: unknown }) => children as any;
  return { Dialog: pass, DialogContent: pass, DialogDescription: pass, DialogTitle: pass };
});

const commander = { id: "c-1", name: "Vesper", createdAt: 1, renamedAt: null, archetype: null, lockedUntil: null };
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

afterEach(() => vi.unstubAllGlobals());

interface Server { name?: () => Response | Promise<Response>; genesis?: () => Response | Promise<Response> }

async function start(server: Server = {}) {
  const posts: Array<{ url: string; body: string }> = [];
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    posts.push({ url, body: String(init?.body) });
    if (url.includes("/genesis")) return server.genesis?.() ?? reply({ status: "seeded", created: true, profile: { archetype: JSON.parse(String(init?.body)).archetype } }, 201);
    return server.name?.() ?? reply({ status: "named", created: true, commander }, 201);
  });
  const client = new QueryClient();
  const onClose = vi.fn();
  const element = (playerId: string, open = true) =>
    createElement(QueryClientProvider, { client }, createElement(PersonalCommanderCeremony, { playerId, open, mode: "new", onClose }));
  let root!: ReactTestRenderer;
  await act(async () => { root = create(element("p")); });
  const byId = (id: string) => root.root.findAll((n) => typeof n.type === "string" && n.props["data-testid"] === id);
  const click = async (id: string) => { await act(async () => byId(id)[0].props.onClick()); await settle(); };
  const type = async (value: string) => act(async () => byId("commander-name-input")[0].props.onChange({ target: { value } }));
  const submitName = async () => { await act(async () => root.root.findByType("form").props.onSubmit({ preventDefault() {} })); await settle(); };
  const render = async (playerId: string, open = true) => { await act(async () => root.update(element(playerId, open))); };
  return { posts, onClose, byId, click, type, submitName, render, text: () => JSON.stringify(root.toJSON()) };
}

async function toDoctrine(server?: Server) {
  const t = await start(server);
  await t.click("ceremony-begin");
  await t.type("Vesper");
  await t.submitName();
  return t;
}

describe("commander creation", () => {
  it("saves nothing until the player confirms, then saves the name and the doctrine once each", async () => {
    const t = await toDoctrine();
    expect(t.byId("ceremony-doctrine-step")).toHaveLength(1);
    await t.click("ceremony-doctrine-architect");
    await t.click("ceremony-doctrine-next");
    expect(t.byId("ceremony-confirm-step")).toHaveLength(1);
    expect(t.text()).toContain("Vesper");
    expect(t.text()).toContain("Architect");
    expect(t.posts).toHaveLength(0);

    await t.click("ceremony-confirm");
    expect(t.posts.map((p) => p.body)).toEqual([JSON.stringify({ name: "Vesper" }), JSON.stringify({ archetype: "architect" })]);
    expect(t.posts[1].url).toContain("/api/commanders/c-1/genesis");
    expect(t.byId("ceremony-named")).toHaveLength(1);
    await t.click("ceremony-continue");
    expect(t.onClose).toHaveBeenCalledWith(expect.objectContaining({ id: "c-1" }));
  });

  it("chooses no doctrine for the player", async () => {
    const t = await toDoctrine();
    expect(t.byId("ceremony-doctrine-next")[0].props.disabled).toBe(true);
    for (const id of ARCHETYPES) expect(t.byId(`ceremony-doctrine-${id}`)[0].props["aria-checked"]).toBe(false);
    await t.click("ceremony-doctrine-reaper");
    expect(ARCHETYPES.filter((id) => t.byId(`ceremony-doctrine-${id}`)[0].props["aria-checked"])).toEqual(["reaper"]);
  });

  it("keeps the typed name and the chosen doctrine when going back", async () => {
    const t = await toDoctrine();
    await t.click("ceremony-doctrine-phantom");
    await t.click("ceremony-doctrine-next");
    await t.click("ceremony-confirm-back");
    expect(t.byId("ceremony-doctrine-phantom")[0].props["aria-checked"]).toBe(true);
    await t.click("ceremony-doctrine-back");
    expect(t.byId("commander-name-input")[0].props.value).toBe("Vesper");
    expect(t.posts).toHaveLength(0);
  });

  it("does not move on with a name the server would refuse", async () => {
    const t = await start();
    await t.click("ceremony-begin");
    await t.type("x");
    await t.submitName();
    expect(t.byId("ceremony-doctrine-step")).toHaveLength(0);
  });

  it("can leave the doctrine for later", async () => {
    const t = await toDoctrine();
    await t.click("ceremony-doctrine-later");
    expect(t.text()).toContain("Not chosen yet");
    await t.click("ceremony-confirm");
    expect(t.posts).toHaveLength(1);
    expect(t.byId("ceremony-named")).toHaveLength(1);
  });

  it("sends one request when Confirm is pressed twice", async () => {
    let answer!: (r: Response) => void;
    const t = await toDoctrine({ name: () => new Promise((r) => { answer = r; }) });
    await t.click("ceremony-doctrine-later");
    const confirm = t.byId("ceremony-confirm")[0].props.onClick;
    await act(async () => { confirm(); confirm(); }); await settle();
    expect(t.posts).toHaveLength(1);
    expect(t.byId("ceremony-confirm")[0].props.disabled).toBe(true);
    await act(async () => answer(reply({ status: "named", created: true, commander }, 201)));
    await settle();
    expect(t.posts).toHaveLength(1);
  });

  it("says exactly what was saved when only the doctrine fails, and retries only that", async () => {
    let fail = true;
    const t = await toDoctrine({ genesis: () => (fail ? reply({ error: "busy" }, 503) : reply({ status: "seeded", created: true, profile: { archetype: "phantom" } }, 201)) });
    await t.click("ceremony-doctrine-phantom");
    await t.click("ceremony-doctrine-next");
    await t.click("ceremony-confirm");
    expect(t.byId("ceremony-confirm-step")).toHaveLength(1);
    expect(t.text()).toContain("doctrine was not saved");
    fail = false;
    await t.click("ceremony-confirm");
    expect(t.posts.filter((p) => p.url.includes("/genesis"))).toHaveLength(2);
    expect(t.posts.filter((p) => !p.url.includes("/genesis"))).toHaveLength(1);
    expect(t.byId("ceremony-named")).toHaveLength(1);
  });

  it("shows the Commander the server already has instead of the typed one", async () => {
    const t = await toDoctrine({
      name: () => reply({ status: "named", created: false, commander: { ...commander, name: "Halcyon", archetype: "sentinel" } }),
      genesis: () => reply({ status: "seeded", created: false, profile: { archetype: "sentinel" } }),
    });
    await t.click("ceremony-doctrine-reaper");
    await t.click("ceremony-doctrine-next");
    await t.click("ceremony-confirm");
    expect(t.text()).toContain("Halcyon");
    expect(t.text()).toContain("Sentinel");
    expect(t.text()).not.toContain("Reaper");
  });

  it("forgets a draft when another player signs in", async () => {
    const t = await toDoctrine();
    await t.render("other");
    expect(t.byId("ceremony-transmission")).toHaveLength(1);
    await t.click("ceremony-begin");
    expect(t.byId("commander-name-input")[0].props.value).toBe("");
  });

  it("keeps the draft when the same player closes and reopens it", async () => {
    const t = await toDoctrine();
    await t.render("p", false);
    await t.render("p", true);
    await t.click("ceremony-begin");
    expect(t.byId("commander-name-input")[0].props.value).toBe("Vesper");
  });
});

describe("doctrine facts", () => {
  it("lists strengths and trade-offs from the server's own trait leanings and promises no bonus", () => {
    for (const id of ARCHETYPES) {
      const { strong, weak } = doctrineLeanings(id);
      expect(strong.length).toBeGreaterThan(0);
      expect(weak.length).toBeGreaterThan(0);
      expect(strong.every((t) => t.amount > 0) && weak.every((t) => t.amount < 0)).toBe(true);
      expect(`${DOCTRINES[id].summary} ${DOCTRINES[id].suits}`).not.toMatch(/\d|%|bonus|faster|stronger|cheaper/i);
    }
    expect(doctrineLeanings("reaper").strong[0].name).toBe("Aggression");
  });
});
