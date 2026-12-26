/** The command table's map: the real plots, seen from above. Drag to pan, wheel to zoom, click to select. */
import { useEffect, useMemo, useRef, useState } from "react";
import { factionColor } from "@/lib/battle/factionColor";
import { hitTest, panBy, project, zoomBy, type MapView, type Size } from "@/lib/battlefront/projection";
import { planetPainter, territoryBaker, type Texture } from "@/lib/battlefront/terrain";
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
/** The planet's surface for one view, being painted: call `step` until it is true, then take `finish()`. */
function planetLayer(texture: Texture, view: MapView, size: Size, scale: number, exact: boolean) {
  const w = Math.ceil(size.w * scale), h = Math.ceil(size.h * scale);
  const layer = document.createElement("canvas");
  layer.width = w; layer.height = h;
  const ctx = layer.getContext("2d")!, image = ctx.createImageData(w, h);
  const step = planetPainter(texture, { ...view, radius: view.radius * scale }, { w, h }, exact, image.data);
  return { step, finish: () => { ctx.putImageData(image, 0, 0); return layer; } };
}

/** Painting longer than this in one go would be felt as a stall. */
const SLICE_MS = 12;

/** The last chart made: coming back to the map, or a refresh with the same holdings, costs nothing. */
let charted: { key: string; texture: Texture } | null = null;

/** The planet's texture, baked in slices. The old one stays on screen until the new one is ready. */
function useChart(parcels: LandParcel[], playerId: string): Texture | null {
  const key = useMemo(() => `${playerId}|${parcels.length}|${parcels.map((p) => `${p.ownerId ?? ""}${p.ownerId ? p.effectiveFaction : ""}${p.biome[0]}`).join()}`, [parcels, playerId]);
  const [texture, setTexture] = useState<Texture | null>(() => (charted?.key === key ? charted.texture : null));
  useEffect(() => {
    if (charted?.key === key) { setTexture(charted.texture); return; }
    if (!parcels.length) return;
    let timer = setTimeout(() => {
      const bake = territoryBaker(parcels, playerId);
      const slice = () => {
        const until = performance.now() + SLICE_MS;
        while (performance.now() < until) {
          const done = bake();
          if (done) { charted = { key, texture: done }; setTexture(done); return; }
        }
        timer = setTimeout(slice);
      };
      slice();
    });
    return () => clearTimeout(timer);
  }, [key]);
  return texture;
}

/** A raised arc from one plot to another, bowed to the left of travel; returns the point a fraction of the way along. */
function strikeArc(ctx: CanvasRenderingContext2D, a: { x: number; y: number }, b: { x: number; y: number }) {
  const bow = Math.min(90, Math.hypot(b.x - a.x, b.y - a.y) * 0.25), len = Math.max(1, Math.hypot(b.x - a.x, b.y - a.y));
  const c = { x: (a.x + b.x) / 2 + ((b.y - a.y) / len) * bow, y: (a.y + b.y) / 2 - ((b.x - a.x) / len) * bow };
  ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.quadraticCurveTo(c.x, c.y, b.x, b.y); ctx.stroke();
  return (k: number) => ({ x: (1 - k) ** 2 * a.x + 2 * (1 - k) * k * c.x + k * k * b.x, y: (1 - k) ** 2 * a.y + 2 * (1 - k) * k * c.y + k * k * b.y });
}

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

  const texture = useChart(parcels, playerId);
  // Coarse at once, so the map follows the hand. Once the view has rested, the exact picture is painted
  // in slices and swapped in whole; moving again drops it.
  const coarse = useMemo(() => {
    if (!size.w || !texture) return null;
    const paint = planetLayer(texture, view, size, 1 / 3, false);
    while (!paint.step());
    return paint.finish();
  }, [texture, view, size]);
  const [sharp, setSharp] = useState<{ layer: HTMLCanvasElement; texture: Texture; view: MapView; size: Size } | null>(null);
  useEffect(() => {
    if (!size.w || !texture) return;
    let timer = setTimeout(() => {
      const paint = planetLayer(texture, view, size, 1, true);
      const slice = () => {
        const until = performance.now() + SLICE_MS;
        while (performance.now() < until) if (paint.step()) { setSharp({ layer: paint.finish(), texture, view, size }); return; }
        timer = setTimeout(slice);
      };
      slice();
    }, 160);
    return () => clearTimeout(timer);
  }, [texture, view, size]);
  const planet = sharp && sharp.texture === texture && sharp.view === view && sharp.size === size ? sharp.layer : coarse;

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
      if (planet) ctx.drawImage(planet, 0, 0, size.w, size.h);
      ctx.strokeStyle = "rgba(103,232,249,0.35)"; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(size.w / 2, size.h / 2, view.radius, 0, Math.PI * 2); ctx.stroke();

      // Plot sites, once there is room to tell them apart; held ones are marked at any zoom.
      const dot = Math.min(6, Math.max(2, view.radius / 500));
      for (const parcel of parcels) {
        if (!parcel.ownerId && view.radius < 900) continue;
        const p = project(parcel.lat, parcel.lng, view, size);
        if (!p || p.x < -dot || p.y < -dot || p.x > size.w + dot || p.y > size.h + dot) continue;
        const s = parcel.ownerId ? dot * 1.6 : dot * 0.7;
        ctx.fillStyle = parcel.ownerId ? colorOf(parcel, playerId) : "rgba(226,232,240,0.35)";
        ctx.fillRect(p.x - s / 2, p.y - s / 2, s, s);
      }

      const t = now();
      for (const battle of pending) {
        const to = byId.get(battle.targetParcelId), from = battle.sourceParcelId ? byId.get(battle.sourceParcelId) : undefined;
        const end = to && project(to.lat, to.lng, view, size);
        if (!end) continue;
        const start = from && project(from.lat, from.lng, view, size);
        const pulse = still ? 0.5 : (t % 1_600) / 1_600;
        // Red is aimed at the viewer's land, cyan is the viewer's strike, amber is between others.
        const tone = battle.defenderId === playerId ? "248,113,113" : battle.attackerId === playerId ? "34,211,238" : "251,191,36";
        ctx.strokeStyle = `rgba(${tone},${1 - pulse})`; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(end.x, end.y, 8 + pulse * 26, 0, Math.PI * 2); ctx.stroke();
        if (!start) continue;
        ctx.strokeStyle = `rgba(${tone},0.9)`; ctx.lineWidth = 2.5; ctx.shadowColor = `rgb(${tone})`; ctx.shadowBlur = 10;
        const along = strikeArc(ctx, start, end);
        // The marker's place is the clock, nothing else.
        const k = Math.min(1, Math.max(0, (t - battle.startTs) / Math.max(1, battle.resolveTs - battle.startTs)));
        const head = along(k), back = along(Math.max(0, k - 0.04));
        const angle = Math.atan2(head.y - back.y || end.y - start.y, head.x - back.x || end.x - start.x);
        ctx.fillStyle = "#f8fafc";
        ctx.beginPath();
        ctx.moveTo(head.x + 10 * Math.cos(angle), head.y + 10 * Math.sin(angle));
        ctx.lineTo(head.x + 7 * Math.cos(angle + 2.5), head.y + 7 * Math.sin(angle + 2.5));
        ctx.lineTo(head.x + 7 * Math.cos(angle - 2.5), head.y + 7 * Math.sin(angle - 2.5));
        ctx.fill(); ctx.shadowBlur = 0;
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
  }, [parcels, playerId, target, originId, battles, view, size, now, planet]);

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
      {!texture && <p className="pointer-events-none absolute inset-x-0 top-1/2 text-center font-display uppercase tracking-[0.2em] text-cyan-200/80" role="status" data-testid="map-charting">Charting the planet…</p>}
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
      <p className="pointer-events-none absolute left-3 top-3 font-mono text-[10px] uppercase tracking-widest text-cyan-200/60">Drag to pan · scroll to zoom · rival plot to attack · your plot to launch from</p>
    </div>
  );
}
