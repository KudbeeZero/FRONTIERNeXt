// Gameplay audit C2 (2026-12-25): with WebGL unavailable the game showed "Something went wrong /
// Error creating WebGL context. / RELOAD", and reloading cannot fix it. The fallback must tell the
// player what to do.
import { describe, expect, it } from "vitest";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ErrorBoundary } from "./ErrorBoundary";

function fallbackFor(message: string): string {
  const boundary = new ErrorBoundary({ children: null });
  boundary.state = ErrorBoundary.getDerivedStateFromError(new Error(message));
  return renderToStaticMarkup(boundary.render() as ReactElement);
}

describe("ErrorBoundary fallback", () => {
  it("explains a WebGL failure and how to fix it", () => {
    const html = fallbackFor("Error creating WebGL context.");
    expect(html).toContain("3D");
    expect(html).toMatch(/hardware acceleration/i);
    expect(html).toMatch(/another browser/i);
  });

  it("recognises the other WebGL failure wordings three.js and browsers use", () => {
    for (const m of ["WebGL is not supported", "A WebGL context could not be created", "WebGL unavailable"]) {
      expect(fallbackFor(m), m).toMatch(/hardware acceleration/i);
    }
  });

  it("does not treat a lost context (a reload can fix it) as missing WebGL", () => {
    expect(fallbackFor("WebGL context lost")).not.toMatch(/hardware acceleration/i);
  });

  it("keeps the plain fallback, with the message, for other errors", () => {
    const html = fallbackFor("Cannot read properties of undefined");
    expect(html).toContain("Something went wrong");
    expect(html).toContain("Cannot read properties of undefined");
    expect(html).not.toMatch(/hardware acceleration/i);
  });
});

describe("ErrorBoundary for a part that could not be loaded", () => {
  it("says what happened in plain words, without a file address", () => {
    const html = fallbackFor("Failed to fetch dynamically imported module: http://localhost:5090/assets/soundtrack-DpKbn1oI.js");
    expect(html).toContain("This page could not be loaded");
    expect(html).not.toContain("soundtrack-DpKbn1oI");
    expect(html).not.toContain("Something went wrong");
  });
});
