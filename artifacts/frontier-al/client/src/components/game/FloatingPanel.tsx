/**
 * A detached desktop panel: drag by the header, resize from the corner, minimize,
 * or dock it back into its rail. Position and size are remembered (useFloatingPanels).
 */
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Minus, PanelRightClose, Square } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  FLOATING_STORAGE_KEY, detach as detachW, dock as dockW, focus as focusW, moveTo, parseFloating, resizeTo,
  serializeFloating, toggleMinimized, type FloatingWindow, type Viewport,
} from "@/lib/floatingPanels";

const TOP_BAR = 64;
const viewport = (): Viewport =>
  typeof window === "undefined" ? { width: 1440, height: 900, top: TOP_BAR } : { width: window.innerWidth, height: window.innerHeight, top: TOP_BAR };

export function useFloatingPanels(knownIds: readonly string[]) {
  const [windows, setWindows] = useState<FloatingWindow[]>(() => {
    try {
      return parseFloating(localStorage.getItem(FLOATING_STORAGE_KEY), knownIds, viewport());
    } catch {
      return [];
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(FLOATING_STORAGE_KEY, serializeFloating(windows));
    } catch {
      /* not remembered */
    }
  }, [windows]);
  // Keep windows reachable when the browser window shrinks.
  useEffect(() => {
    const onResize = () => setWindows((s) => s.map((w) => moveTo([w], w.id, w.x, w.y, viewport())[0]));
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  return {
    windows,
    isDetached: useCallback((id: string) => windows.some((w) => w.id === id), [windows]),
    detach: useCallback((id: string) => setWindows((s) => detachW(s, id, viewport())), []),
    dock: useCallback((id: string) => setWindows((s) => dockW(s, id)), []),
    focus: useCallback((id: string) => setWindows((s) => focusW(s, id)), []),
    move: useCallback((id: string, x: number, y: number) => setWindows((s) => moveTo(s, id, x, y, viewport())), []),
    resize: useCallback((id: string, w: number, h: number) => setWindows((s) => resizeTo(s, id, w, h, viewport())), []),
    toggleMinimized: useCallback((id: string) => setWindows((s) => toggleMinimized(s, id)), []),
    reset: useCallback(() => setWindows([]), []),
  };
}

type Controller = ReturnType<typeof useFloatingPanels>;

/** Pointer drag that reports absolute positions; used for both move and resize. */
function startDrag(e: React.PointerEvent, onMove: (dx: number, dy: number) => void) {
  if (e.button !== 0) return;
  e.preventDefault();
  const sx = e.clientX;
  const sy = e.clientY;
  const target = e.currentTarget as HTMLElement;
  target.setPointerCapture(e.pointerId);
  const move = (ev: PointerEvent) => onMove(ev.clientX - sx, ev.clientY - sy);
  const up = (ev: PointerEvent) => {
    target.releasePointerCapture(ev.pointerId);
    target.removeEventListener("pointermove", move);
    target.removeEventListener("pointerup", up);
  };
  target.addEventListener("pointermove", move);
  target.addEventListener("pointerup", up);
}

export function FloatingPanel({ win, title, controller, children }: { win: FloatingWindow; title: string; controller: Controller; children: ReactNode }) {
  return (
    <section
      role="dialog"
      aria-label={`${title} window`}
      data-testid={`floating-${win.id}`}
      onPointerDownCapture={() => controller.focus(win.id)}
      className="hidden md:flex fixed flex-col overflow-hidden rounded-lg border border-primary/25 bg-background/90 backdrop-blur-md shadow-lg shadow-black/40"
      style={{ left: win.x, top: win.y, width: win.w, height: win.minimized ? 32 : win.h, zIndex: 40 + win.z }}
    >
      <header
        className="flex items-center gap-1.5 px-2 h-8 shrink-0 border-b border-primary/20 bg-primary/10 cursor-grab active:cursor-grabbing select-none touch-none"
        onPointerDown={(e) => startDrag(e, (dx, dy) => controller.move(win.id, win.x + dx, win.y + dy))}
        data-testid={`floating-handle-${win.id}`}
      >
        <span className="font-display text-[11px] uppercase tracking-wider text-foreground/90 truncate flex-1">{title}</span>
        <button
          type="button"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => controller.toggleMinimized(win.id)}
          className="p-0.5 rounded text-muted-foreground hover:text-foreground hover:bg-primary/20"
          aria-label={win.minimized ? `Restore ${title}` : `Minimize ${title}`}
          data-testid={`floating-minimize-${win.id}`}
        >
          {win.minimized ? <Square className="w-3 h-3" /> : <Minus className="w-3 h-3" />}
        </button>
        <button
          type="button"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => controller.dock(win.id)}
          className="p-0.5 rounded text-muted-foreground hover:text-foreground hover:bg-primary/20"
          aria-label={`Dock ${title} back into the side panel`}
          title="Dock back into the side panel"
          data-testid={`floating-dock-${win.id}`}
        >
          <PanelRightClose className="w-3.5 h-3.5" />
        </button>
      </header>
      {!win.minimized && <div className="flex-1 min-h-0 overflow-auto flex flex-col">{children}</div>}
      {!win.minimized && (
        <div
          onPointerDown={(e) => startDrag(e, (dx, dy) => controller.resize(win.id, win.w + dx, win.h + dy))}
          className={cn("absolute bottom-0 right-0 w-4 h-4 cursor-se-resize text-primary/50 hover:text-primary touch-none")}
          aria-hidden
          data-testid={`floating-resize-${win.id}`}
          style={{ background: "linear-gradient(135deg, transparent 0 50%, currentColor 50% 60%, transparent 60% 70%, currentColor 70% 80%, transparent 80%)" }}
        />
      )}
    </section>
  );
}

/** Shown in a rail while its panel floats, so the same panel is never on screen twice. */
export function DetachedPlaceholder({ title, onShow, onDock }: { title: string; onShow: () => void; onDock: () => void }) {
  return (
    <div className="flex-1 flex flex-col items-center justify-center gap-3 p-6 text-center" data-testid="detached-placeholder">
      <p className="text-xs text-muted-foreground">{title} is open in its own window.</p>
      <div className="flex gap-2">
        <button type="button" onClick={onShow} className="rounded border border-primary/30 px-3 py-1.5 text-[11px] font-display uppercase tracking-wider text-primary hover:bg-primary/10">
          Show window
        </button>
        <button type="button" onClick={onDock} className="rounded border border-border px-3 py-1.5 text-[11px] font-display uppercase tracking-wider text-muted-foreground hover:text-foreground" data-testid="detached-dock">
          Dock here
        </button>
      </div>
    </div>
  );
}
