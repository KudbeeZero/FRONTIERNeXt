import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { DefendCallout } from "./MapCallout";

describe("the card beside an attacked plot", () => {
  it("offers the defence of a plot under attack, promising nothing about the result", () => {
    const html = renderToStaticMarkup(<DefendCallout plotId={7} left="5m 0s" onOpen={() => {}} />);
    expect(html).toContain("5m 0s");
    expect(html).not.toMatch(/win|chance|stop|save/i);
  });
});
