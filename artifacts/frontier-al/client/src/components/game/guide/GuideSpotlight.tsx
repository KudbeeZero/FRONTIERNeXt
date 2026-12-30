/** A ring around the control an objective is about. It never takes a click and never moves the page by itself. */
import { useEffect, useState } from "react";

interface Box { top: number; left: number; width: number; height: number }

const find = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);

/** The first of `ids` that the player can actually see: on screen, and not underneath something else. */
export function visibleTarget(ids: readonly string[]): HTMLElement | null {
  for (const id of ids) {
    const el = find(id);
    if (!el) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 4 || r.height < 4) continue;
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    if (x < 0 || y < 0 || x > window.innerWidth || y > window.innerHeight) continue;
    const top = document.elementFromPoint(x, y);
    if (top && (el.contains(top) || top.contains(el))) return el;
  }
  return null;
}

/** Always on screen, so never a reason to scroll or to stop waiting for the window behind it. */
const MENU = /^(hud|rail)-/;

/** Bring the deepest existing target into view, once its window has had time to open. */
export function revealTarget(ids: readonly string[], smooth: boolean): void {
  let tries = 0;
  const attempt = () => {
    const el = ids.filter((id) => !MENU.test(id)).map(find).find(Boolean);
    if (el) { el.scrollIntoView({ block: "center", behavior: smooth ? "smooth" : "auto" }); return; }
    if (++tries < 15) setTimeout(attempt, 150);
  };
  setTimeout(attempt, 50);
}

export function GuideSpotlight({ targets }: { targets: readonly string[] }) {
  const [box, setBox] = useState<Box | null>(null);
  const key = targets.join(",");
  useEffect(() => {
    const measure = () => {
      const r = visibleTarget(key ? key.split(",") : [])?.getBoundingClientRect();
      setBox((old) => {
        if (!r) return null;
        const next = { top: Math.round(r.top) - 4, left: Math.round(r.left) - 4, width: Math.round(r.width) + 8, height: Math.round(r.height) + 8 };
        return old && old.top === next.top && old.left === next.left && old.width === next.width && old.height === next.height ? old : next;
      });
    };
    measure();
    const timer = setInterval(measure, 300);
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => {
      clearInterval(timer);
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
    };
  }, [key]);
  if (!box) return null;
  return (
    <div
      aria-hidden
      data-testid="guide-spotlight"
      className="pointer-events-none fixed z-[59] rounded-xl border-2 border-amber-300 shadow-[0_0_18px_rgba(252,211,77,0.55)] motion-safe:animate-pulse"
      style={box}
    />
  );
}
