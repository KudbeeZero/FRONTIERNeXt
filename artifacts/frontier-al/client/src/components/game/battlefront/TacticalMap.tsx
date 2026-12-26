/** The command table's map: the real plots, seen from above. Drag to pan, wheel to zoom, click to select. */
import { useEffect, useRef, useState } from "react";
import { factionColor } from "@/lib/battle/factionColor";
import { hitTest, panBy, project, zoomBy, type MapView, type Size } from "@/lib/battlefront/projection";
import type { Battle, LandParcel } from "@shared/schema";

export interface TacticalMapProps {
  parcels: LandParcel[];
  playerId: string;
  targetId: string | null;
  originId: string | null;
  battles: Battle[];
  now: () => number;
  onPick: (parcel: LandParcel) => void;
}

/** White: no faction uses it. */
const MINE = "#f8fafc";
const colorOf = (p: LandParcel, playerId: string) => (p.ownerId === playerId ? MINE : p.ownerId ? factionColor(p.effectiveFaction) : "rgba(148,163,184,0.28)");
const describe = (p: LandParcel, playerId: string) =>
  `#${p.plotId} · ${p.biome} · ${p.ownerId === playerId ? "yours" : p.ownerId ? `${p.effectiveFaction ?? "unaligned"} held` : "unclaimed"}`;

export function TacticalMap({ parcels, playerId, targetId, originId, battles, now, onPick }: TacticalMapProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState<Size>({ w: 0, h: 0 });
  const target = parcels.find((p) => p.id === targetId) ?? null;
  const home = target ?? parcels.find((p) => p.ownerId === playerId) ?? parcels[0];
  const [view, setView] = useState<MapView>({ lat: home?.lat ?? 0, lng: home?.lng ?? 0, radius: 1_600 });
  const [hover, setHover] = useState<{ x: number; y: number; parcel: LandParcel } | null>(null);
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null);

  // A target chosen elsewhere is brought into view.
  useEffect(() => { if (target) setView((v) => ({ ...v, lat: target.lat, lng: target.lng })); }, [targetId]);

  useEffect(() => {
    const el = canvas.current!;
    const observer = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    observer.observe(el);
    // Not React's onWheel: that listener is passive and cannot stop the page from scrolling.
    const wheel = (e: WheelEvent) => { e.preventDefault(); setView((v) => zoomBy(v, Math.exp(-e.deltaY * 0.0012))); };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => { observer.disconnect(); el.removeEventListener("wheel", wheel); };
  }, []);

  useEffect(() => {
    const el = canvas.current, ctx = el?.getContext("2d");
    if (!el || !ctx || !size.w) return;
    const ratio = window.devicePixelRatio || 1;
    el.width = size.w * ratio; el.height = size.h * ratio;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const byId = new Map(parcels.map((p) => [p.id, p]));
    const pending = battles.filter((b) => b.status === "pending");
    let frame = 0;
    const draw = () => {
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.fillStyle = "#030712"; ctx.fillRect(0, 0, size.w, size.h);
      const sea = ctx.createRadialGradient(size.w / 2, size.h / 2, 0, size.w / 2, size.h / 2, view.radius);
      sea.addColorStop(0, "#0b2a3f"); sea.addColorStop(1, "#04101d");
      ctx.fillStyle = sea;
      ctx.beginPath(); ctx.arc(size.w / 2, size.h / 2, view.radius, 0, Math.PI * 2); ctx.fill();

      ctx.strokeStyle = "rgba(103,232,249,0.08)"; ctx.lineWidth = 1;
      const line = (points: [number, number][]) => {
        ctx.beginPath(); let down = false;
        for (const [lat, lng] of points) { const p = project(lat, lng, view, size); if (p) { down ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y); } down = !!p; }
        ctx.stroke();
      };
      for (let lat = -80; lat <= 80; lat += 10) line(Array.from({ length: 181 }, (_, i) => [lat, i * 2 - 180]));
      for (let lng = -180; lng < 180; lng += 10) line(Array.from({ length: 81 }, (_, i) => [i * 2 - 80, lng]));

      const dot = Math.min(12, Math.max(2, view.radius / 260));
      for (const parcel of parcels) {
        const p = project(parcel.lat, parcel.lng, view, size);
        if (!p || p.x < -dot || p.y < -dot || p.x > size.w + dot || p.y > size.h + dot) continue;
        const s = parcel.ownerId ? dot * 1.5 : dot;
        ctx.fillStyle = colorOf(parcel, playerId);
        ctx.fillRect(p.x - s / 2, p.y - s / 2, s, s);
      }

      const t = now();
      for (const battle of pending) {
        const to = byId.get(battle.targetParcelId), from = battle.sourceParcelId ? byId.get(battle.sourceParcelId) : undefined;
        const end = to && project(to.lat, to.lng, view, size);
        if (!end) continue;
        const start = from && project(from.lat, from.lng, view, size);
        const pulse = still ? 0.5 : (t % 1_600) / 1_600;
        ctx.strokeStyle = `rgba(248,113,113,${1 - pulse})`; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(end.x, end.y, 8 + pulse * 22, 0, Math.PI * 2); ctx.stroke();
        if (!start) continue;
        ctx.setLineDash([6, 6]); ctx.strokeStyle = "rgba(248,113,113,0.6)";
        ctx.beginPath(); ctx.moveTo(start.x, start.y); ctx.lineTo(end.x, end.y); ctx.stroke(); ctx.setLineDash([]);
        // The marker's place is the clock, nothing else.
        const k = Math.min(1, Math.max(0, (t - battle.startTs) / Math.max(1, battle.resolveTs - battle.startTs)));
        ctx.fillStyle = "#fca5a5";
        ctx.beginPath(); ctx.arc(start.x + (end.x - start.x) * k, start.y + (end.y - start.y) * k, 4, 0, Math.PI * 2); ctx.fill();
      }

      const origin = originId ? byId.get(originId) : undefined;
      const o = origin && project(origin.lat, origin.lng, view, size), a = target && project(target.lat, target.lng, view, size);
      if (o && a) { ctx.setLineDash([3, 7]); ctx.strokeStyle = "rgba(34,211,238,0.7)"; ctx.beginPath(); ctx.moveTo(o.x, o.y); ctx.lineTo(a.x, a.y); ctx.stroke(); ctx.setLineDash([]); }
      if (o) { ctx.strokeStyle = MINE; ctx.lineWidth = 2; ctx.strokeRect(o.x - 11, o.y - 11, 22, 22); }
      if (a) {
        ctx.strokeStyle = "#f87171"; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(a.x, a.y, 16, 0, Math.PI * 2);
        for (const [x, y] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { ctx.moveTo(a.x + x * 11, a.y + y * 11); ctx.lineTo(a.x + x * 24, a.y + y * 24); }
        ctx.stroke();
      }
      if (pending.length && !still) frame = requestAnimationFrame(draw);
    };
    draw();
    // With motion reduced the markers still have to move with the clock.
    const tick = pending.length && still ? setInterval(draw, 5_000) : undefined;
    return () => { cancelAnimationFrame(frame); clearInterval(tick); };
  }, [parcels, playerId, target, originId, battles, view, size, now]);

  const at = (e: React.PointerEvent) => { const r = canvas.current!.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  return (
    <div className="relative h-full w-full overflow-hidden" data-testid="tactical-map">
      <canvas
        ref={canvas}
        aria-label="Tactical map. Drag to pan, scroll to zoom, click a plot to select it."
        className={`block h-full w-full touch-none ${hover ? "cursor-pointer" : "cursor-grab active:cursor-grabbing"}`}
        onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); drag.current = { ...at(e), moved: false }; }}
        onPointerMove={(e) => {
          const p = at(e), d = drag.current;
          if (d) {
            if (d.moved || Math.hypot(p.x - d.x, p.y - d.y) > 4) { setView((v) => panBy(v, p.x - d.x, p.y - d.y)); drag.current = { ...p, moved: true }; setHover(null); }
            return;
          }
          const parcel = hitTest(parcels, view, size, p.x, p.y, 12);
          setHover(parcel ? { ...p, parcel } : null);
        }}
        onPointerUp={(e) => {
          const p = at(e), d = drag.current; drag.current = null;
          if (!d || d.moved) return;
          const parcel = hitTest(parcels, view, size, p.x, p.y, 14);
          if (parcel) onPick(parcel);
        }}
        onPointerLeave={() => setHover(null)}
      />
      {hover && (
        <div className="pointer-events-none absolute whitespace-nowrap rounded border border-cyan-500/40 bg-slate-950/95 px-2 py-1 font-mono text-[11px]" style={{ left: Math.min(hover.x + 14, size.w - 220), top: hover.y + 14 }}>
          {describe(hover.parcel, playerId)}
        </div>
      )}
      <div className="absolute bottom-3 right-3 flex flex-col gap-1">
        {([["+", 1.35], ["−", 1 / 1.35]] as const).map(([label, factor]) => (
          <button key={label} type="button" aria-label={factor > 1 ? "Zoom in" : "Zoom out"} onClick={() => setView((v) => zoomBy(v, factor))} className="h-9 w-9 rounded border border-border bg-slate-950/90 font-mono text-lg hover:border-cyan-400">{label}</button>
        ))}
      </div>
      <ul className="pointer-events-none absolute bottom-3 left-3 flex gap-3 rounded bg-slate-950/80 px-2 py-1 font-mono text-[10px]" aria-label="Map key">
        {[["yours", MINE], ...[...new Set(parcels.filter((p) => p.ownerId && p.ownerId !== playerId && p.effectiveFaction).map((p) => p.effectiveFaction!))].sort().map((f) => [f, factionColor(f)]), ["unclaimed", "rgba(148,163,184,0.45)"]].map(([label, color]) => (
          <li key={label} className="flex items-center gap-1"><span className="h-2 w-2" style={{ background: color }} />{label}</li>
        ))}
      </ul>
      <p className="pointer-events-none absolute left-3 top-3 font-mono text-[10px] uppercase tracking-widest text-cyan-200/60">Drag to pan · scroll to zoom · red plot to attack · your plot to launch from</p>
    </div>
  );
}
