import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { DefendCallout, TargetCallout } from "./MapCallout";

const base = { plotId: 412, holder: "KRONOS", chance: 0.81, cost: "120 iron · 80 fuel", ready: true, reason: "Launch attack", onLaunch: () => {} };
const button = (html: string) => /<button[^>]*>/.exec(html)![0];

describe("the card beside a chosen plot", () => {
  it("shows the server's forecast and the cost before the button that spends it", () => {
    const html = renderToStaticMarkup(<TargetCallout {...base} />);
    for (const fact of ["#412", "KRONOS", "81%", "120 iron · 80 fuel", "12 hours"]) expect(html.indexOf(fact)).toBeGreaterThan(-1);
    expect(html.indexOf("120 iron · 80 fuel")).toBeLessThan(html.indexOf("<button"));
    expect(button(html)).not.toContain('disabled=""');
  });
  it("says why it cannot launch, and cannot be pressed", () => {
    const html = renderToStaticMarkup(<TargetCallout {...base} ready={false} reason="Not enough iron or fuel" />);
    expect(button(html)).toContain('disabled=""');
    expect(html).toContain("Not enough iron or fuel");
  });
  it("shows no chance until the server has given one", () => {
    expect(renderToStaticMarkup(<TargetCallout {...base} chance={null} />)).not.toContain("%");
  });
  it("offers the defence of a plot under attack, promising nothing about the result", () => {
    const html = renderToStaticMarkup(<DefendCallout plotId={7} left="5m 0s" onOpen={() => {}} />);
    expect(html).toContain("5m 0s");
    expect(html).not.toMatch(/win|chance|stop|save/i);
  });
});
