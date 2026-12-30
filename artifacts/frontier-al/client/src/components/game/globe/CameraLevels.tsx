/** Planet / Region / Settlement: one press to each height. */
import { Factory, Footprints, Globe2, Hexagon } from "lucide-react";
import { LIVING } from "@/lib/living/flag";
import { inspect } from "@/lib/globe/inspect";
import type { MapBase } from "@shared/territory";
import { CAMERA_LEVELS, requestCamera, useCameraLevel, type CameraLevel } from "@/lib/globe/cameraLevel";
import { cn } from "@/lib/utils";

const ICON: Record<CameraLevel, typeof Globe2> = { planet: Globe2, region: Hexagon, settlement: Factory };

export function CameraLevels({ bases, currentPlayerId, selected, land }: {
  bases: readonly MapBase[];
  currentPlayerId: string | null;
  /** One plot of the player's, for before anything is built and nothing is selected. */
  land?: { lat: number; lng: number };
  selected: { id: string; lat: number; lng: number; ownerId?: string | null } | undefined;
}) {
  const level = useCameraLevel();
  const own = bases.filter((b) => b.ownerId === currentPlayerId);
  // Land of the player's own counts before its first building stands.
  const home = own.find((b) => b.parcelId === selected?.id) ?? (selected && currentPlayerId && selected.ownerId === currentPlayerId ? selected : own[0] ?? land ?? null);
  const walk = LIVING ? bases.find((b) => b.parcelId === selected?.id) ?? (selected ? undefined : own[0]) : undefined;
  return (<>
    {/* A phone has no row of heights; the way down to the settlement stands beside the palette. */}
    {LIVING && walk && <button type="button" onClick={() => inspect(walk.parcelId, "headquarters")} data-testid="camera-walk-phone" className="pointer-events-auto absolute bottom-[calc(var(--nav-h)+0.25rem)] left-[3.75rem] z-20 flex min-h-11 items-center gap-1.5 rounded-lg border border-amber-300/50 bg-slate-950/80 px-3 text-sm font-medium text-amber-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300 md:hidden"><Footprints className="h-4 w-4" aria-hidden />Walk</button>}
    <div role="group" aria-label="Map distance" className="absolute bottom-[4.5rem] left-1/2 z-20 flex -translate-x-1/2 gap-1 pointer-events-auto max-md:hidden" data-testid="camera-levels">
      {CAMERA_LEVELS.map(({ id, label, help }) => {
        const Icon = ICON[id];
        const at = id === "settlement" ? home : id === "region" ? selected ?? home : null;
        const off = id !== "planet" && !at;
        return (
          <button
            key={id} type="button" disabled={off} aria-pressed={level === id}
            title={off ? "Claim a territory first" : help}
            onClick={() => requestCamera(id, at && { lat: at.lat, lng: at.lng })}
            data-testid={`camera-${id}`}
            className={cn(
              "flex min-h-8 items-center gap-1.5 rounded-md border bg-slate-950/75 px-2.5 text-xs font-medium backdrop-blur focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300 disabled:opacity-40",
              level === id ? "border-cyan-400 text-cyan-100" : "border-white/15 text-slate-200 hover:border-cyan-500/60",
            )}
          >
            <Icon className="h-3.5 w-3.5" aria-hidden />{/* By the width of the free map, not of the window: open panels can leave little of it. */}<span className="map-label">{label}</span>
          </button>
        );
      })}
      {LIVING && (
        <button type="button" disabled={!walk} onClick={() => walk && inspect(walk.parcelId, "headquarters")} data-testid="camera-walk" title={walk ? "Walk round this settlement with the panels put away." : "Nothing is built here yet"}
          className="flex min-h-8 items-center gap-1.5 rounded-md border border-amber-300/50 bg-slate-950/75 px-2.5 text-xs font-medium text-amber-100 backdrop-blur hover:border-amber-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300 disabled:opacity-40">
          <Footprints className="h-3.5 w-3.5" aria-hidden /><span className="map-label">Walk</span>
        </button>
      )}
    </div>
  </>);
}
