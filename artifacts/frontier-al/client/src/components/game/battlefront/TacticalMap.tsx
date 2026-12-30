/** The command table's map: the real plots, seen from above. Drag to pan, wheel to zoom, click to select. */
import { plotLookup } from "@/lib/plotIndex";
import { useEffect, useMemo, useRef, useState } from "react";
import { factionColor } from "@/lib/battle/factionColor";
import { boxAt, cardLeft, cellOutline, chipSpot, hitTest, homeRadius, hoverSpot, keyAction, needsRecentre, panBy, plotPx, project, reachFor, zoomAt, zoomBy, type MapView, type Size } from "@/lib/battlefront/projection";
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
  /** Orders that belong to one plot, shown beside it. */
  callout?: { parcelId: string; node: React.ReactNode; /** An orders card: given the map's full height. */ tall?: boolean } | null;
}

/** Sides are told apart by letter as well as colour. */
export const markOf = (p: LandParcel, playerId: string) => (p.ownerId === playerId ? "★" : (p.effectiveFaction ?? "?").charAt(0).toUpperCase());

/** A ring that reads on any ground: dark underneath, colour on top. */
function ring(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string, width: number) {
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.strokeStyle = "rgba(2,6,23,0.85)"; ctx.lineWidth = width + 3; ctx.stroke();
  ctx.strokeStyle = color; ctx.lineWidth = width; ctx.stroke();
}

/** A tile's edge that reads on any ground. */
function trace(ctx: CanvasRenderingContext2D, shape: { x: number; y: number }[], color: string, width: number) {
  ctx.beginPath(); shape.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))); ctx.closePath();
  ctx.lineJoin = "round";
  ctx.strokeStyle = "rgba(2,6,23,0.85)"; ctx.lineWidth = width + 3; ctx.stroke();
  ctx.strokeStyle = color; ctx.lineWidth = width; ctx.stroke();
}

function chip(ctx: CanvasRenderingContext2D, x: number, y: number, text: string, color: string) {
  ctx.font = "bold 11px ui-monospace, monospace"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  const w = ctx.measureText(text).width + 12;
  ctx.fillStyle = "rgba(2,6,23,0.92)"; ctx.fillRect(x - w / 2, y - 9, w, 18);
  ctx.strokeStyle = color; ctx.lineWidth = 1; ctx.strokeRect(x - w / 2, y - 9, w, 18);
  ctx.fillStyle = color; ctx.fillText(text, x, y + 0.5);
}

/** White: no faction uses it. */
const MINE = "#f8fafc";
const colorOf = (p: LandParcel, playerId: string) => (p.ownerId === playerId ? MINE : p.ownerId ? factionColor(p.effectiveFaction) : "rgba(148,163,184,0.28)");
/** The planet's surface for one view, being painted: call `step` until it is true, then take `finish()`. */
const MOVING_PIXELS = 120_000;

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

/** Where the player left the map: a battle takes its place, and it comes back as it was. */
let leftAt: MapView | null = null;

/** The last chart made: coming back to the map, or a refresh with the same holdings, costs nothing. */
let charted: { key: string; texture: Texture } | null = null;

/** The planet's texture, baked in slices. The old one stays on screen until the new one is ready. */
function useChart(parcels: LandParcel[], playerId: string): Texture | null {
  const key = useMemo(() => `${playerId}|${parcels.length}|${parcels.map((p) => `${p.ownerId ?? ""}${p.ownerId ? p.effectiveFaction : ""}${p.biome[0]}`).join()}`, [parcels, playerId]);
  const [texture, setTexture] = useState<Texture | null>(() => (charted?.key === key ? charted.texture : null));
  useEffect(() => {
    if (charted?.key === key) { setTexture(charted.texture); return; }
    if (!parcels.length) return;
    let timer: ReturnType<typeof setTimeout>;
    /** Bakes a slice at a time, then hands the picture on. */
    const run = (bake: () => Texture | null, done: (t: Texture) => void) => {
      const slice = () => {
        const until = performance.now() + SLICE_MS;
        while (performance.now() < until) {
          const t = bake();
          if (t) { done(t); return; }
        }
        timer = setTimeout(slice);
      };
      slice();
    };
    const full = () => run(territoryBaker(parcels, playerId), (t) => { charted = { key, texture: t }; setTexture(t); });
    // With nothing on screen yet, a ninth of the texels first: the map is there, and can be picked, far sooner.
    timer = setTimeout(() => (texture ? full() : run(territoryBaker(parcels, playerId, 720, 360), (t) => { setTexture(t); timer = setTimeout(full); })));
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

export function TacticalMap({ parcels, playerId, targetId, originId, battles, now, onPick, callout }: TacticalMapProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState<Size>({ w: 0, h: 0 });
  const target = parcels.find((p) => p.id === targetId) ?? null;
  const home = target ?? parcels.find((p) => p.ownerId === playerId) ?? parcels[0];
  const [view, setView] = useState<MapView>(() => leftAt ?? { lat: home?.lat ?? 0, lng: home?.lng ?? 0, radius: 1_600 });
  useEffect(() => { if (sized.current) leftAt = view; }, [view]);
  const sized = useRef(leftAt !== null);
  const [hover, setHover] = useState<{ x: number; y: number; parcel: LandParcel } | null>(null);
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const [keys, setKeys] = useState(false);

  const texture = useChart(parcels, playerId);
  // Coarse at once, so the map follows the hand. Once the view has rested, the exact picture is painted
  // in slices and swapped in whole; moving again drops it.
  const coarse = useMemo(() => {
    if (!size.w || !texture) return null;
    // A third of the screen, but never so many pixels that a drag frame is late on a big one.
    const paint = planetLayer(texture, view, size, Math.min(1 / 3, Math.sqrt(MOVING_PIXELS / (size.w * size.h))), false);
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

  // The starting zoom follows the size of the map, once it is known.
  useEffect(() => { if (size.w && !sized.current) { sized.current = true; setView((v) => ({ ...v, radius: homeRadius(size) })); } }, [size]);

  // A target chosen elsewhere is brought into view.
  useEffect(() => {
    if (target && size.w && needsRecentre(project(target.lat, target.lng, view, size), size)) setView((v) => ({ ...v, lat: target.lat, lng: target.lng }));
  }, [targetId, size.w > 0]);

  useEffect(() => {
    const el = canvas.current!;
    const observer = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    observer.observe(el);
    // Not React's onWheel: that listener is passive and cannot stop the page from scrolling.
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      setView((v) => zoomAt(v, Math.exp(-e.deltaY * 0.0012), e.clientX - r.left, e.clientY - r.top, { w: el.clientWidth, h: el.clientHeight }));
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => { observer.disconnect(); el.removeEventListener("wheel", wheel); };
  }, []);

  // The tiles of the plots being talked about, worked out once per view rather than every frame.
  const tiles = useMemo(() => {
    const wide = plotPx(view.radius);
    const tile = (parcel: LandParcel | null | undefined) => {
      const at = parcel && size.w ? project(parcel.lat, parcel.lng, view, size) : null;
      if (!at || wide < 14) return null;
      const near: { x: number; y: number }[] = [];
      for (const other of parcels) {
        if (other.id === parcel!.id) continue;
        const p = project(other.lat, other.lng, view, size);
        if (p && Math.abs(p.x - at.x) < wide * 2 && Math.abs(p.y - at.y) < wide * 2) near.push(p);
      }
      return cellOutline(at, near, wide);
    };
    return { target: tile(target), origin: tile(parcels.find((p) => p.id === originId)), hover: tile(hover?.parcel) };
  }, [parcels, target, originId, hover?.parcel, view, size]);

  const still = useMemo(() => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false, []);
  const ratio = typeof window === "undefined" ? 1 : window.devicePixelRatio || 1;
  const backing = useRef<HTMLCanvasElement | null>(null);
  const ground = useMemo(() => {
    if (!size.w) return null;
    const layer = (backing.current ??= document.createElement("canvas"));
    if (layer.width !== size.w * ratio || layer.height !== size.h * ratio) { layer.width = size.w * ratio; layer.height = size.h * ratio; }
    const ctx = layer.getContext("2d")!;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.fillStyle = "#030712"; ctx.fillRect(0, 0, size.w, size.h);
    if (planet) ctx.drawImage(planet, 0, 0, size.w, size.h);
    ctx.strokeStyle = "rgba(103,232,249,0.35)"; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(size.w / 2, size.h / 2, view.radius, 0, Math.PI * 2); ctx.stroke();
    // Plot sites, once there is room to tell them apart; held ones are marked at any zoom.
    const dot = Math.min(6, Math.max(2, view.radius / 500));
    // Numbers are painted last, over tiles and labels, so a neighbour never hides one.
    const numbers: { x: number; y: number; text: string }[] = [], badges: { x: number; y: number; r: number }[] = [];
    for (const parcel of parcels) {
      if (!parcel.ownerId && view.radius < 900) continue;
      const p = project(parcel.lat, parcel.lng, view, size);
      if (!p || p.x < -dot || p.y < -dot || p.x > size.w + dot || p.y > size.h + dot) continue;
      const color = parcel.ownerId ? colorOf(parcel, playerId) : "rgba(226,232,240,0.35)";
      if (parcel.ownerId && plotPx(view.radius) >= 26) {
        const r = Math.min(13, plotPx(view.radius) * 0.24);
        ctx.fillStyle = "rgba(2,6,23,0.88)"; ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = color; ctx.font = `bold ${Math.round(r * 1.35)}px ui-monospace, monospace`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
        ctx.fillText(markOf(parcel, playerId), p.x, p.y + 0.5);
        badges.push({ x: p.x, y: p.y, r });
        if (plotPx(view.radius) >= 44) numbers.push({ x: p.x, y: p.y + r + 8, text: `#${parcel.plotId}` });
        continue;
      }
      const side = parcel.ownerId ? dot * 1.6 : dot * 0.7;
      ctx.fillStyle = color;
      ctx.fillRect(p.x - side / 2, p.y - side / 2, side, side);
    }
    return { layer, numbers, badges };
  }, [parcels, playerId, view, size, planet, ratio]);

  useEffect(() => {
    const el = canvas.current, ctx = el?.getContext("2d");
    if (!el || !ctx || !ground) return;
    if (el.width !== ground.layer.width || el.height !== ground.layer.height) { el.width = ground.layer.width; el.height = ground.layer.height; }
    const byId = plotLookup(parcels).byId;
    const pending = battles.filter((b) => b.status === "pending");
    let frame = 0;
    const draw = () => {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(ground.layer, 0, 0);
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);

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
      // The chosen plots are ringed at their own size and named; a label steps aside from numbers and badges.
      const taken = [...ground.numbers.map((n) => boxAt(n, n.text.length * 7 + 4, 13)), ...ground.badges.map((b) => boxAt(b, b.r * 2, b.r * 2))];
      // The orders card lies over the map: a label under it would be lost.
      if (place) { const h = cardRef.current?.offsetHeight ?? 0; taken.push(boxAt({ x: place.left + wide / 2, y: place.top + h / 2 }, wide, h)); }
      const chips: [number, number, string, string][] = [];
      const label = (at: { x: number; y: number }, reach: number, text: string, color: string, prefer: -1 | 1) => {
        const width = text.length * 7 + 14, spot = chipSpot(at, reach, width, prefer, taken);
        taken.push(boxAt(spot, width, 18));
        chips.push([spot.x, spot.y, text, color]);
      };
      const r = Math.max(16, plotPx(view.radius) * 0.55);
      if (o) { if (tiles.origin) trace(ctx, tiles.origin, MINE, 2.5); else ring(ctx, o.x, o.y, r, MINE, 2.5); label(o, r, "LAUNCH", MINE, -1); }
      if (a) {
        if (tiles.target) trace(ctx, tiles.target, "#f87171", 3.5); else ring(ctx, a.x, a.y, r, "#f87171", 3.5);
        ctx.strokeStyle = "#f87171"; ctx.lineWidth = 3; ctx.beginPath();
        for (const [x, y] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { ctx.moveTo(a.x + x * (r - 5), a.y + y * (r - 5)); ctx.lineTo(a.x + x * (r + 8), a.y + y * (r + 8)); }
        ctx.stroke();
        label(a, r, "TARGET", "#fca5a5", 1);
      }
      ctx.font = "11px ui-monospace, monospace"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.strokeStyle = "rgba(2,6,23,0.95)"; ctx.lineWidth = 3; ctx.fillStyle = "#e2e8f0"; ctx.lineJoin = "round";
      for (const n of ground.numbers) { ctx.strokeText(n.text, n.x, n.y); ctx.fillText(n.text, n.x, n.y); }
      // After every outline, so none runs through a label.
      for (const c of chips) chip(ctx, ...c);
      // What the pointer is over, and the middle of the view when the keyboard is in use.
      const h = hover && project(hover.parcel.lat, hover.parcel.lng, view, size);
      if (h) { if (tiles.hover) trace(ctx, tiles.hover, "#f8fafc", 1.5); else ring(ctx, h.x, h.y, 12, "#f8fafc", 1.5); }
      if (keys) {
        ctx.strokeStyle = "#22d3ee"; ctx.lineWidth = 2; ctx.beginPath();
        for (const [x, y] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { ctx.moveTo(size.w / 2 + x * 6, size.h / 2 + y * 6); ctx.lineTo(size.w / 2 + x * 18, size.h / 2 + y * 18); }
        ctx.stroke();
      }
      if (pending.length && !still) frame = requestAnimationFrame(draw);
    };
    draw();
    // With motion reduced the markers still have to move with the clock.
    const tick = pending.length && still ? setInterval(draw, 5_000) : undefined;
    return () => { cancelAnimationFrame(frame); clearInterval(tick); };
  }, [parcels, playerId, target, originId, battles, view, size, now, ground, hover, keys, tiles, callout?.parcelId]);

  const owed = useRef({ x: 0, y: 0, frame: 0 });
  const pan = (dx: number, dy: number) => {
    const o = owed.current;
    o.x += dx; o.y += dy;
    o.frame ||= requestAnimationFrame(() => { const { x, y } = o; o.x = o.y = o.frame = 0; setView((v) => panBy(v, x, y)); });
  };
  useEffect(() => () => cancelAnimationFrame(owed.current.frame), []);

  const [note, setNote] = useState("");
  useEffect(() => { if (!note) return; const t = setTimeout(() => setNote(""), 2_500); return () => clearTimeout(t); }, [note]);
  const choose = (parcel: LandParcel) => {
    setNote(parcel.ownerId ? "" : `Plot #${parcel.plotId} is unclaimed: nothing to raid.`);
    if (parcel.ownerId) onPick(parcel);
  };
  const press = (e: React.KeyboardEvent) => {
    const action = keyAction(e.key);
    if (!action) return;
    e.preventDefault(); setKeys(true); setHover(null);
    if ("pan" in action) setView((v) => panBy(v, ...action.pan));
    else if ("zoom" in action) setView((v) => zoomBy(v, action.zoom));
    else if ("home" in action) { const to = target ?? home; if (to) setView((v) => ({ lat: to.lat, lng: to.lng, radius: homeRadius(size) })); }
    else {
      const parcel = hitTest(parcels, view, size, size.w / 2, size.h / 2, Math.max(30, reachFor(view.radius)));
      if (parcel) choose(parcel);
    }
  };

  const anchored = callout && parcels.find((p) => p.id === callout.parcelId);
  const anchor = anchored ? project(anchored.lat, anchored.lng, view, size) : null;
  const beside = anchor && anchor.x > 0 && anchor.x < size.w && anchor.y > 0 && anchor.y < size.h ? anchor : null;
  const reach = Math.max(16, plotPx(view.radius) * 0.55) + 16;
  const wide = typeof window !== "undefined" && window.innerWidth >= 2200
    ? (callout?.tall ? 448 : 320) : (callout?.tall ? 352 : 256);

  const launchPlot = parcels.find((p) => p.id === originId && p.id !== callout?.parcelId);
  const launchAt = launchPlot ? project(launchPlot.lat, launchPlot.lng, view, size) : null;

  const place = beside && { left: cardLeft(beside.x, reach, wide, size, launchAt?.x ?? null), ...(callout!.tall ? { top: 36, maxHeight: size.h - 80 } : { top: Math.min(Math.max(beside.y - 90, 36), Math.max(36, size.h - 250)) }) };
  const cardRef = useRef<HTMLDivElement>(null);
  // The plot with the open card needs no second label.
  const label = hover && hover.parcel.id !== callout?.parcelId
    ? hoverSpot(hover, size, place && { left: place.left, top: place.top, w: wide, h: cardRef.current?.offsetHeight ?? size.h })
    : null;

  const at = (e: React.PointerEvent) => { const r = canvas.current!.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  return (
    <div className="relative h-full w-full overflow-hidden" data-testid="tactical-map" data-detail={!texture ? undefined : texture.w > 720 && planet === sharp?.layer ? "full" : "coarse"} data-view={`${view.lat},${view.lng},${view.radius}`} data-target-x={beside?.x} data-target-y={beside?.y}>
      <canvas
        ref={canvas}
        aria-label="Tactical map. Drag or use the arrow keys to pan, scroll or plus and minus to zoom, click or press Enter to select a plot."
        tabIndex={0}
        onKeyDown={press}
        onBlur={() => setKeys(false)}
        className={`block h-full w-full touch-none focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-cyan-400 ${hover ? "cursor-pointer" : "cursor-grab active:cursor-grabbing"}`}
        onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); drag.current = { ...at(e), moved: false }; setKeys(false); }}
        onPointerMove={(e) => {
          const p = at(e), d = drag.current;
          if (d) {
            if (d.moved || Math.hypot(p.x - d.x, p.y - d.y) > 4) { pan(p.x - d.x, p.y - d.y); drag.current = { ...p, moved: true }; setHover(null); }
            return;
          }
          const parcel = hitTest(parcels, view, size, p.x, p.y, reachFor(view.radius));
          setHover(parcel ? { ...p, parcel } : null);
        }}
        onPointerUp={(e) => {
          const p = at(e), d = drag.current; drag.current = null;
          if (!d || d.moved) return;
          const parcel = hitTest(parcels, view, size, p.x, p.y, reachFor(view.radius));
          if (parcel) choose(parcel);
        }}
        onPointerLeave={() => setHover(null)}
      />
      {!texture && <p className="pointer-events-none absolute inset-x-0 top-1/2 text-center font-display uppercase tracking-[0.2em] text-cyan-200/80" role="status" data-testid="map-charting">Charting the planet…</p>}
      {note && <p className="pointer-events-none absolute left-1/2 top-10 -translate-x-1/2 rounded border border-border bg-slate-950/95 px-3 py-1 text-xs" role="status" data-testid="map-note">{note}</p>}
      {place && (
        <div ref={cardRef} className="absolute flex flex-col" style={place}>
          {callout!.node}
        </div>
      )}
      {hover && label && (
        <div data-testid="map-hover" className="pointer-events-none absolute whitespace-nowrap rounded border border-cyan-500/40 bg-slate-950/95 px-2 py-1 font-mono text-[11px]" style={label}>
          {describe(hover.parcel, playerId)}
        </div>
      )}
      <div className="absolute bottom-3 right-3 flex flex-col gap-1">
        {([["+", 1.35], ["−", 1 / 1.35]] as const).map(([label, factor]) => (
          <button key={label} type="button" aria-label={factor > 1 ? "Zoom in" : "Zoom out"} onClick={() => setView((v) => zoomBy(v, factor))} className="h-9 w-9 rounded border border-border bg-slate-950/90 font-mono text-lg hover:border-cyan-400">{label}</button>
        ))}
      </div>
      <ul className="pointer-events-none absolute bottom-3 left-3 mr-16 flex flex-wrap gap-x-3 gap-y-0.5 rounded bg-slate-950/90 px-2 py-1 font-mono text-[11px] min-[2200px]:text-sm" aria-label="Map key">
        {[["yours", MINE], ...[...new Set(parcels.filter((p) => p.ownerId && p.ownerId !== playerId && p.effectiveFaction).map((p) => p.effectiveFaction!))].sort().map((f) => [f, factionColor(f)]), ["unclaimed", "rgba(148,163,184,0.45)"]].map(([label, color]) => (
          <li key={label} className="flex items-center gap-1 whitespace-nowrap">{label === "unclaimed" ? <span className="h-2 w-2" style={{ background: color }} /> : <span className="font-bold" style={{ color }} aria-hidden>{label === "yours" ? "★" : label.charAt(0).toUpperCase()}</span>}{label}</li>
        ))}
      </ul>
      <p className="pointer-events-none absolute left-3 top-3 mr-3 rounded bg-slate-950/85 px-2 py-1 text-xs text-cyan-50 min-[2200px]:text-sm">Drag to move, scroll to zoom. Choose a rival plot to attack, or your own to launch from.</p>
    </div>
  );
}
