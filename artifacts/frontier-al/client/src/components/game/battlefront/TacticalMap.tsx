/** The command table's map: the real plots, seen from above. Drag to pan, wheel to zoom, click to select. */
import { useEffect, useMemo, useRef, useState } from "react";
import { factionColor } from "@/lib/battle/factionColor";
import { hitTest, panBy, project, zoomBy, type MapView, type Size } from "@/lib/battlefront/projection";
import { bakeTerritory, type Texture } from "@/lib/battlefront/terrain";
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
/** The planet's surface for one view: only re-made when the view or the holdings change. */
function paintPlanet(texture: Texture, view: MapView, size: Size, scale: number, smooth: boolean): HTMLCanvasElement {
  const w = Math.ceil(size.w * scale), h = Math.ceil(size.h * scale), radius = view.radius * scale;
  const layer = document.createElement("canvas");
  layer.width = w; layer.height = h;
  const ctx = layer.getContext("2d")!, image = ctx.createImageData(w, h), out = image.data;
  const RAD = Math.PI / 180, sin0 = Math.sin(view.lat * RAD), cos0 = Math.cos(view.lat * RAD);
  const perX = texture.w / (2 * Math.PI), perY = texture.h / Math.PI, turn = (view.lng + 180) * RAD;
  // The inverse projection of lib/battlefront/terrain.ts unproject, written flat: it runs per pixel.
  for (let y = 0; y < h; y++) {
    const b = (h / 2 - y - 0.5) / radius;
    for (let x = 0; x < w; x++) {
      const a = (x + 0.5 - w / 2) / radius, r2 = a * a + b * b;
      if (r2 >= 1) continue;
      const c = Math.sqrt(1 - r2);
      const lat = Math.asin(c * sin0 + b * cos0), lng = turn + Math.atan2(a, c * cos0 - b * sin0);
      const to = (y * w + x) * 4;
      // Light falls off towards the limb so the disc reads as a globe.
      const light = 1 - 0.55 * r2 * Math.sqrt(r2);
      const u = lng * perX, v = (Math.PI / 2 - lat) * perY, src = texture.data, tw = texture.w, th = texture.h;
      if (!smooth) {
        let tx = u | 0;
        if (tx >= tw) tx -= tw; else if (tx < 0) tx += tw;
        const from = (Math.min(th - 1, v | 0) * tw + tx) * 4;
        out[to] = src[from] * light; out[to + 1] = src[from + 1] * light; out[to + 2] = src[from + 2] * light;
      } else {
        // Blend the four texels around the point, so borders come out as lines, not steps.
        const x0 = Math.floor(u - 0.5), y0 = Math.floor(v - 0.5), fx = u - 0.5 - x0, fy = v - 0.5 - y0;
        const xa = ((x0 % tw) + tw) % tw, xb = (xa + 1) % tw, ya = Math.max(0, Math.min(th - 1, y0)) * tw, yb = Math.max(0, Math.min(th - 1, y0 + 1)) * tw;
        const p = (ya + xa) * 4, q = (ya + xb) * 4, r = (yb + xa) * 4, s = (yb + xb) * 4;
        const wp = (1 - fx) * (1 - fy) * light, wq = fx * (1 - fy) * light, wr = (1 - fx) * fy * light, ws = fx * fy * light;
        out[to] = src[p] * wp + src[q] * wq + src[r] * wr + src[s] * ws;
        out[to + 1] = src[p + 1] * wp + src[q + 1] * wq + src[r + 1] * wr + src[s + 1] * ws;
        out[to + 2] = src[p + 2] * wp + src[q + 2] * wq + src[r + 2] * wr + src[s + 2] * ws;
      }
      out[to + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  return layer;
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

  // The painting depends on who holds what, not on every refresh of the game state.
  const holdings = parcels.map((p) => p.ownerId ?? "").join();
  const texture = useMemo(() => bakeTerritory(parcels, playerId), [holdings, parcels.length, playerId]);
  // Coarse while the view is moving, sharp once it has rested.
  const [rested, setRested] = useState<MapView | null>(null);
  useEffect(() => { const t = setTimeout(() => setRested(view), 160); return () => clearTimeout(t); }, [view]);
  const sharp = rested === view;
  const planet = useMemo(() => (size.w ? paintPlanet(texture, view, size, sharp ? 1 : 1 / 3, sharp) : null), [texture, view, size, sharp]);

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
    if (!el || !ctx || !size.w || !planet) return;
    const ratio = window.devicePixelRatio || 1;
    el.width = size.w * ratio; el.height = size.h * ratio;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const byId = new Map(parcels.map((p) => [p.id, p]));
    const pending = battles.filter((b) => b.status === "pending");
    let frame = 0;
    const draw = () => {
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.fillStyle = "#030712"; ctx.fillRect(0, 0, size.w, size.h);
      ctx.drawImage(planet, 0, 0, size.w, size.h);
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
