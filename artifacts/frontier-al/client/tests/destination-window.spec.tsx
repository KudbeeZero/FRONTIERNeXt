import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { placeOf } from "@/lib/destinations";
import { DestinationWindow } from "@/components/game/destination/DestinationWindow";
import { NavDock } from "@/components/game/destination/NavDock";

const nothing = () => {};
const render = (tab: "commander" | "battles", hq?: "officers") =>
  renderToStaticMarkup(<DestinationWindow place={placeOf(tab, hq)} onReturn={nothing} onSection={nothing}><p>inside</p></DestinationWindow>);

describe("destination window", () => {
  it("is a named dialog with one way back and its content", () => {
    const html = render("commander");
    expect(html).toMatch(/role="dialog"[^>]*aria-labelledby="destination-title"/);
    expect(html).toContain("Command Headquarters");
    expect(html).toContain('data-testid="destination-return"');
    expect(html).toContain("inside");
  });
  it("marks the room the player is in", () => {
    expect(render("commander", "officers")).toMatch(/aria-current="page"[^>]*data-testid="hq-tab-officers"/);
  });
  it("shows no room bar for a place with a single room", () => {
    expect(render("inventory")).not.toContain('data-testid="destination-nav"');
  });
});

describe("the menu", () => {
  it("offers the five places and says which one is open, or needs attention", () => {
    const html = renderToStaticMarkup(<NavDock openId="commander" onPick={nothing} alerts={{ battle: "You are under attack." }} />);
    for (const id of ["land", "battle", "commander", "market", "world"]) expect(html).toContain(`data-testid="rail-group-${id}"`);
    expect(html).toContain("under attack");
  });
});
