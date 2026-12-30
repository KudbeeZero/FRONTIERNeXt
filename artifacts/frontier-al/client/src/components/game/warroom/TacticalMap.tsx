/** The planet laid flat: the same picture as the globe, who holds what, and the attacks under way. Drawn from the live world. */
import { plotLookup } from "@/lib/plotIndex";
import { useEffect, useMemo, useRef } from "react";
import { type Battle, type LandParcel } from "@shared/schema";
import { cn } from "@/lib/utils";

const W = 1200;
const H = 600;
export const mapPoint = (p: { lat: number; lng: number }) => ({ x: ((((p.lng + 180) % 360) + 360) % 360 / 360) * W, y: ((90 - p.lat) / 180) * H });
type Spot = Pick<LandParcel, "id" | "plotId" | "lat" | "lng" | "ownerId">;

export const HOLDER = { mine: "#74f2b4", rival: "#ffb27a", ai: "#c9b8ff" } as const;

export function TacticalMap({ parcels, aiIds, playerId, battles, picked, onPick }: {
  parcels: readonly Spot[]; aiIds: ReadonlySet<string>; playerId?: string;
  /** Attacks under way. */
  battles: readonly Battle[];
  picked: string | null; onPick: (battleId: string) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  // Redrawn when a plot changes hands, not on every refresh of the game state.
  const owners = useMemo(() => parcels.filter((p) => p.ownerId).map((p) => `${p.id}:${p.ownerId}`).join(), [parcels]);
  useEffect(() => {
    const ctx = canvas.current?.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, W, H);
    const held = parcels.filter((p) => p.ownerId).sort((a) => (a.ownerId === playerId ? 1 : -1));
    for (const p of held) {
      const { x, y } = mapPoint(p);
      const mine = p.ownerId === playerId;
      ctx.fillStyle = mine ? HOLDER.mine : aiIds.has(p.ownerId!) ? HOLDER.ai : HOLDER.rival;
      const size = mine ? 11 : 8;
      ctx.strokeStyle = "rgba(0,0,0,.8)"; ctx.lineWidth = 2; ctx.strokeRect(x - size / 2, y - size / 2, size, size);
      ctx.fillRect(x - size / 2, y - size / 2, size, size);
      if (mine) { ctx.strokeStyle = "rgba(116,242,180,.5)"; ctx.lineWidth = 2; ctx.strokeRect(x - 10, y - 10, 20, 20); }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [owners, parcels.length, playerId, aiIds]);

  const byId = plotLookup(parcels).byId;
  return (
    <div className="relative aspect-[2/1] w-full overflow-hidden rounded-lg border border-white/15 bg-[#060a14]" data-testid="tactical-map">
      <img src="/textures/planets/ascendancy/planet_albedo.webp" alt="" className="absolute inset-0 h-full w-full object-fill opacity-60 [filter:saturate(.45)_brightness(.7)]" decoding="async" />
      <canvas ref={canvas} width={W} height={H} className="absolute inset-0 h-full w-full" role="img" aria-label="Flat map of the planet with your land, rival land and attacks under way" />
      <svg viewBox={`0 0 ${W} ${H}`} className="absolute inset-0 h-full w-full">
        {[1, 2, 3, 4, 5].map((i) => <line key={`v${i}`} x1={(W / 6) * i} x2={(W / 6) * i} y1={0} y2={H} stroke="white" strokeOpacity=".07" />)}
        {[1, 2].map((i) => <line key={`h${i}`} y1={(H / 3) * i} y2={(H / 3) * i} x1={0} x2={W} stroke="white" strokeOpacity=".07" />)}
        {battles.map((b) => {
          const target = byId.get(b.targetParcelId);
          if (!target) return null;
          const to = mapPoint(target);
          const source = b.sourceParcelId ? byId.get(b.sourceParcelId) : undefined;
          const from = source && mapPoint(source);
          const tone = b.defenderId === playerId ? "#ff6b7a" : b.attackerId === playerId ? "#7dd3fc" : "#ffb27a";
          return (
            <g key={b.id} stroke={tone} fill="none">
              {from && <path d={`M${from.x} ${from.y} Q${(from.x + to.x) / 2} ${Math.min(from.y, to.y) - Math.hypot(to.x - from.x, to.y - from.y) / 4} ${to.x} ${to.y}`} strokeWidth="2.5" strokeDasharray="8 6" className="war-line" />}
              <circle cx={to.x} cy={to.y} r={picked === b.id ? 22 : 15} strokeWidth="3" />
              <circle cx={to.x} cy={to.y} r="4" fill={tone} />
              <circle cx={to.x} cy={to.y} r="28" fill="transparent" stroke="none" className="cursor-pointer" onClick={() => onPick(b.id)}><title>{`Attack on plot #${target.plotId}`}</title></circle>
            </g>
          );
        })}
      </svg>
      <ul className="absolute bottom-2 left-2 flex flex-wrap gap-x-3 gap-y-1 rounded-md bg-black/70 px-2.5 py-1.5 text-xs text-white/85">
        {([["Yours", HOLDER.mine], ["Rivals", HOLDER.rival], ["AI factions", HOLDER.ai]] as const).map(([label, color]) => <li key={label} className={cn("flex items-center gap-1.5")}><span className="h-2.5 w-2.5" style={{ background: color }} aria-hidden />{label}</li>)}
      </ul>
    </div>
  );
}
