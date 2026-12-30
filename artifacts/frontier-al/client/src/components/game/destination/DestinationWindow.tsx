/**
 * One frame for every large place of the game: the planet stays behind it, slightly darkened, and the way back is
 * always in the same corner. The place itself decides only what goes inside.
 */
import { useEffect, useRef, type CSSProperties, type ReactNode } from "react";
import { CornerUpLeft, PictureInPicture2 } from "lucide-react";
import { THEME_ACCENT, type OpenPlace, type PlaceSection } from "@/lib/destinations";
import { cn } from "@/lib/utils";
import { InPlace } from "./inPlace";

export interface DestinationWindowProps {
  place: OpenPlace;
  /** Overrides the place's own colour: the commander's doctrine, in the Headquarters. */
  accent?: string;
  /** Beside the title: the doctrine's emblem, or nothing. */
  emblem?: ReactNode;
  onReturn: () => void;
  onSection: (section: PlaceSection) => void;
  /** Opens this section in a small movable window instead. */
  onDetach?: () => void;
  /** Where the first-game guide places itself, so it never covers the content. */
  guideSlot?: (el: HTMLDivElement | null) => void;
  children: ReactNode;
}

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80";

export function DestinationWindow({ place, accent, emblem, onReturn, onSection, onDetach, guideSlot, children }: DestinationWindowProps) {
  const heading = useRef<HTMLHeadingElement>(null);
  // Keyboard and screen reader users arrive at the title, and go back to where they were.
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    heading.current?.focus({ preventScroll: true });
    return () => { if (before?.isConnected) before.focus({ preventScroll: true }); };
  }, []);

  return (
    <div className="dest-root fixed inset-x-0 bottom-[var(--nav-h)] top-[var(--top-h)] z-[45] md:right-[4.75rem]" data-testid="destination" data-place={place.id} data-section={place.current.id}>
      <button type="button" tabIndex={-1} aria-hidden onClick={onReturn} className="dest-scrim absolute inset-0 cursor-default" data-testid="destination-scrim" />
      <section
        role="dialog"
        aria-labelledby="destination-title"
        data-theme={place.theme}
        className="dest-frame absolute inset-0 mx-auto flex max-w-[100rem] flex-col md:inset-2 lg:inset-3"
        style={{ "--dest": accent ?? THEME_ACCENT[place.theme] } as CSSProperties}
      >
        <span aria-hidden className="dest-corners" />
        <header className="flex shrink-0 items-center gap-3 border-b border-white/10 px-3 py-1.5 md:px-4 md:py-2.5 lg:px-6 [@media(max-height:500px)]:py-1">
          <span className="contents max-md:hidden">{emblem}</span>
          <div className="min-w-0 flex-1">
            <h2 id="destination-title" ref={heading} tabIndex={-1} className="truncate font-display text-base font-bold uppercase tracking-[.14em] text-white outline-none max-md:whitespace-normal max-md:text-sm max-md:leading-tight max-md:tracking-normal lg:text-lg">{place.title}</h2>
            <p className="truncate text-xs text-white/70 max-md:line-clamp-2 max-md:whitespace-normal [@media(max-height:600px)]:hidden" data-testid="rail-tab-help">{place.current.help}</p>
          </div>
          {onDetach && (
            <button type="button" onClick={onDetach} data-testid="detach-rail-panel" title={`Open ${place.current.label} in a small window beside the planet`} aria-label={`Open ${place.current.label} in a small window beside the planet`} className={cn("hidden h-9 w-9 shrink-0 place-items-center rounded-lg text-white/60 hover:bg-white/10 hover:text-white md:grid", FOCUS)}>
              <PictureInPicture2 className="h-4 w-4" aria-hidden />
            </button>
          )}
          <button type="button" onClick={onReturn} data-testid="destination-return" title="Back to the planet (Esc)" className={cn("flex h-11 shrink-0 items-center gap-2 rounded-lg md:h-9 border border-white/25 bg-white/5 px-3.5 text-sm font-semibold text-white hover:border-white/50 hover:bg-white/15", FOCUS)}>
            <CornerUpLeft className="h-4 w-4" aria-hidden />Return
          </button>
        </header>

        <div key={place.current.id} className="dest-body flex min-h-0 flex-1 flex-col overflow-hidden"><InPlace.Provider value={true}>{children}</InPlace.Provider></div>

        <div ref={guideSlot} className="shrink-0 empty:hidden" data-testid="destination-guide" />

        {place.sections.length > 1 && (
          <nav aria-label={place.title} data-testid="destination-nav" className="flex shrink-0 justify-center border-t border-white/10 bg-black/25 md:gap-1 md:px-2 lg:gap-2">
            {place.sections.map((s) => {
              const active = s.id === place.current.id;
              return (
                <button key={s.id} type="button" onClick={() => onSection(s)} aria-current={active ? "page" : undefined} data-testid={s.testId} title={s.help} className={cn("dest-tab min-h-11 min-w-0 flex-1 px-0.5 py-3 font-display text-xs font-semibold tracking-normal md:flex-none md:uppercase md:px-3 md:text-xs md:tracking-[.12em] lg:px-6 lg:text-[13px] [@media(max-height:500px)]:py-1", FOCUS, active ? "is-active text-white" : "text-white/60 hover:text-white")}>
                  {s.label}
                </button>
              );
            })}
          </nav>
        )}
      </section>
    </div>
  );
}
