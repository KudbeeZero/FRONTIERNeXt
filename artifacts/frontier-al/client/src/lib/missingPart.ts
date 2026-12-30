/**
 * Pages and scenes that are fetched when they are needed. After the game has been updated, a tab that was already
 * open asks for a file of the old version, which is gone. Loading the page again brings the new version, so that is
 * done for the player: once, and only if the game can be reached. Otherwise the error goes on to the ErrorBoundary.
 */
import { lazy, type ComponentType } from "react";

export const isMissingPart = (message: string | null | undefined): boolean =>
  !!message && /dynamically imported module|importing a module script failed|unable to preload css/i.test(message);

/** A second reload within this time would be a loop. */
const AGAIN_MS = 60_000;
const KEY = "frontier:reloaded-for-update";

export interface PartWorld {
  now(): number; wait(ms: number): Promise<void>; serverAnswers(): Promise<boolean>;
  lastReload(): number; /** False if it could not be remembered. */ noteReload(at: number): boolean; reload(): void;
}
const browser: PartWorld = {
  now: () => Date.now(), wait: (ms) => new Promise((r) => setTimeout(r, ms)),
  serverAnswers: () => fetch("/health", { cache: "no-store" }).then((r) => r.ok, () => false),
  lastReload: () => { try { return Number(window.sessionStorage.getItem(KEY)) || 0; } catch { return 0; } },
  noteReload: (at) => { try { window.sessionStorage.setItem(KEY, String(at)); return true; } catch { return false; } },
  reload: () => window.location.reload(),
};

export async function loadPart<T>(load: () => Promise<T>, w: PartWorld = browser): Promise<T> {
  const missing = (e: unknown) => isMissingPart((e as Error)?.message);
  try { return await load(); } catch (first) {
    if (!missing(first)) throw first;
    await w.wait(800);
    try { return await load(); } catch (e) {
      if (!missing(e) || w.now() - w.lastReload() < AGAIN_MS || !(await w.serverAnswers()) || !w.noteReload(w.now())) throw e;
      w.reload();
      return new Promise<T>(() => { /* the page is on its way out: no error in the meantime */ });
    }
  }
}

/** Pictures carry their version in their names too, so an update takes the old ones away under an open tab. */
export interface PictureWorld extends Pick<PartWorld, "now" | "serverAnswers" | "lastReload" | "noteReload" | "reload"> { gone(src: string): Promise<boolean> }
const pictures: PictureWorld = { ...browser, gone: (src) => fetch(src, { method: "HEAD", cache: "no-store" }).then((r) => r.status === 404, () => false) };
export async function lostPicture(src: string, w: PictureWorld = pictures): Promise<void> {
  if (!/\/assets\//.test(src) || w.now() - w.lastReload() < AGAIN_MS) return;
  if (!(await w.serverAnswers()) || !(await w.gone(src)) || !w.noteReload(w.now())) return;
  w.reload();
}
export function watchForLostPictures(): void {
  window.addEventListener("error", (e) => { if (e.target instanceof HTMLImageElement) void lostPicture(e.target.currentSrc || e.target.src); }, true);
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the same bound React.lazy itself uses
export const lazyPart = <C extends ComponentType<any>>(load: () => Promise<{ default: C }>) => lazy(() => loadPart(load));
