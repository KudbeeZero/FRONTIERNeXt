import { useEffect, useState } from "react";

/**
 * three.js redraws by itself when the browser hands a lost WebGL context back.
 * Some browsers (mostly on phones) never do, leaving the globe blank. This calls
 * `rebuild` once if the context is still gone after `waitMs` with the tab shown.
 */
export function watchContextLoss(
  canvas: EventTarget,
  doc: EventTarget & { visibilityState: string },
  rebuild: () => void,
  waitMs = 4000,
): () => void {
  let lost = false;
  let done = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const schedule = () => {
    clearTimeout(timer);
    if (!lost || done || doc.visibilityState !== "visible") return;
    timer = setTimeout(() => {
      done = true;
      rebuild();
    }, waitMs);
  };
  const onLost = (event: Event) => {
    event.preventDefault(); // without this the browser never restores
    lost = true;
    schedule();
  };
  const onRestored = () => {
    lost = false;
    clearTimeout(timer);
  };

  canvas.addEventListener("webglcontextlost", onLost);
  canvas.addEventListener("webglcontextrestored", onRestored);
  doc.addEventListener("visibilitychange", schedule);
  return () => {
    clearTimeout(timer);
    canvas.removeEventListener("webglcontextlost", onLost);
    canvas.removeEventListener("webglcontextrestored", onRestored);
    doc.removeEventListener("visibilitychange", schedule);
  };
}

/** `canvasKey` changes when the Canvas has to be rebuilt; pass the new DOM node to `onCanvas`. */
export function useContextRecovery() {
  const [canvas, setCanvas] = useState<HTMLCanvasElement | null>(null);
  const [canvasKey, setCanvasKey] = useState(0);

  useEffect(() => {
    if (!canvas) return;
    return watchContextLoss(canvas, document, () => setCanvasKey((k) => k + 1));
  }, [canvas]);

  return { canvasKey, onCanvas: setCanvas };
}
