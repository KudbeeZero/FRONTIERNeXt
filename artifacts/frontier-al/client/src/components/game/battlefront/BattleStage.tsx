/**
 * The picture of one battle: the target's terrain and works, the strike, and the recorded beats. It draws what it is
 * told (how far the strike is, which beat, who held) and nothing it was not: no losses, no damage beyond the result.
 */
import { useEffect, useRef } from "react";
import type { BattleBeatKind } from "@shared/battle-sequence";
import type { CameraDirection } from "@/lib/battle/cameraDirector";
import { usePrefersReducedMotion } from "@/hooks/usePrefersReducedMotion";
import { BIOME_RGB } from "@/lib/battlefront/terrain";

export interface BattleStageProps {
  /** power null: not told to this viewer. */
  attacker: { name: string; color: string; power: number | null; role?: string };
  defender: { name: string; color: string; power: number | null; role?: string };
  /** 0 to 1 along the way from the attacker to the defender. */
  travel: number;
  /** Null while the battle is still running: nothing after transit has happened yet. */
  beat: BattleBeatKind | null;
  fortLevels: number;
  outcome: "attacker_wins" | "defender_wins" | null;
  biome?: string;
  improvements?: readonly { type: string; level?: number }[] | null;
  troops?: number;
  /** Time into the current beat, ms: the playback's clock, so pausing pauses the blast too. */
  beatAge?: number;
  camera?: CameraDirection | null;
}

const W = 1600, H = 900, GROUND = 660, FROM = 360, TO = 1240;
const AFTER_IMPACT: BattleBeatKind[] = ["impact", "clash", "swing", "resolve", "aftermath"];
/** The same numbers every time: scenery must not jump between frames. */
const seeded = (n: number) => { const v = Math.sin(n * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v); };
const shade = (rgb: readonly number[], k: number) => `rgb(${rgb.map((c) => Math.max(0, Math.min(255, Math.round(c * k)))).join(",")})`;
const craftAt = (k: number, lane: number) => ({ x: FROM + (TO - 190 - FROM) * k, y: GROUND - 60 - Math.sin(Math.PI * Math.min(1, k * 0.92)) * (300 - lane * 14) + lane * 22 });

export function BattleStage({ attacker, defender, travel, beat, fortLevels, outcome, biome = "plains", improvements, troops = 1, beatAge = 0, camera }: BattleStageProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const still = usePrefersReducedMotion();
  const done = beat === "resolve" || beat === "aftermath";
  const lost = done && outcome === "attacker_wins", held = done && outcome === "defender_wins";
  const scene = useRef({ travel, beat, beatAge, camera, lost, held });
  scene.current = { travel, beat, beatAge, camera, lost, held };
  const levelOf = (type: string) => (improvements ?? []).filter((i) => i.type === type).reduce((n, i) => n + (i.level ?? 1), 0);
  const turrets = levelOf("turret"), shields = levelOf("shield_gen"), walls = levelOf("fortress");

  useEffect(() => {
    const el = canvas.current, ctx = el?.getContext("2d");
    if (!el || !ctx) return;
    const ground = BIOME_RGB[biome] ?? BIOME_RGB.plains;
    let frame = 0;
    const draw = (now: number) => {
      const { travel, beat, beatAge, camera, lost, held } = scene.current;
      const ratio = window.devicePixelRatio || 1, w = el.clientWidth, h = el.clientHeight;
      if (el.width !== Math.round(w * ratio) || el.height !== Math.round(h * ratio)) { el.width = Math.round(w * ratio); el.height = Math.round(h * ratio); }
      const t = still ? 0 : now / 1000, age = beatAge / 1000;
      const hit = !!beat && AFTER_IMPACT.includes(beat);
      // Cover the box, then let the director lean towards the action.
      const cover = Math.max(w / W, h / H), lean = still || !camera?.active ? 0 : camera.weight;
      const zoom = cover * (1 + 0.1 * lean);
      const focusX = W / 2 + (FROM + (TO - FROM) * (camera?.arcT ?? 0.5) - W / 2) * 0.35 * lean, focusY = H / 2 + 60 * lean;
      const jolt = !still && beat === "impact" ? Math.max(0, 1 - age) * 14 : 0;
      const fit = (value: number, span: number, view: number) => Math.min(Math.max(value, view / 2), span - view / 2);
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.translate(w / 2, h / 2); ctx.scale(zoom, zoom);
      ctx.translate(-fit(focusX, W, w / zoom) + Math.sin(t * 61) * jolt, -fit(focusY, H, h / zoom) + Math.cos(t * 47) * jolt);

      const sky = ctx.createLinearGradient(0, 0, 0, GROUND);
      sky.addColorStop(0, "#030712"); sky.addColorStop(1, shade(ground, 0.75));
      ctx.fillStyle = sky; ctx.fillRect(-100, -100, W + 200, H + 200);
      ctx.fillStyle = "rgba(226,232,240,0.7)";
      for (let i = 0; i < 90; i++) ctx.fillRect(seeded(i) * W, seeded(i + 200) * 360, 2, 2);

      // Three ridges of the target's own terrain.
      const peak = biome === "mountain" || biome === "volcanic" ? 230 : biome === "water" ? 16 : biome === "desert" ? 90 : 130;
      [[0.45, 120, 1], [0.6, 60, 2], [0.8, 10, 3]].forEach(([tone, lift, layer]) => {
        ctx.fillStyle = shade(ground, tone);
        ctx.beginPath(); ctx.moveTo(-100, H);
        const step = biome === "mountain" || biome === "volcanic" ? 130 : 80;
        for (let x = -100, i = 0; x <= W + 100; x += step, i++) ctx.lineTo(x, GROUND - lift - seeded(i + layer * 37) * peak);
        ctx.lineTo(W + 100, H); ctx.fill();
      });
      if (biome === "volcanic") { ctx.fillStyle = "rgba(249,115,22,0.18)"; ctx.fillRect(-100, GROUND - 90, W + 200, 90); }
      const field = ctx.createLinearGradient(0, GROUND, 0, H);
      field.addColorStop(0, shade(ground, 1.15)); field.addColorStop(1, shade(ground, 0.4));
      ctx.fillStyle = field; ctx.fillRect(-100, GROUND, W + 200, H);
      const sun = ctx.createRadialGradient(W / 2, GROUND - 190, 0, W / 2, GROUND - 190, 620);
      sun.addColorStop(0, "rgba(251,191,36,0.22)"); sun.addColorStop(1, "rgba(251,191,36,0)");
      ctx.fillStyle = sun; ctx.fillRect(-100, 0, W + 200, H);
      ctx.strokeStyle = shade(ground, 1.35); ctx.lineWidth = 3;
      for (let i = 0; i < 60; i++) {
        const x = seeded(i + 500) * W, y = GROUND + 20 + seeded(i + 600) * 210;
        ctx.beginPath();
        if (biome === "forest") { ctx.moveTo(x - 14, y); ctx.lineTo(x, y - 44); ctx.lineTo(x + 14, y); }
        else if (biome === "water") { ctx.moveTo(x - 26, y); ctx.quadraticCurveTo(x, y - 10 + Math.sin(t * 2 + i) * 6, x + 26, y); }
        else if (biome === "swamp" || biome === "plains") { ctx.moveTo(x, y); ctx.lineTo(x - 4, y - 18); ctx.moveTo(x, y); ctx.lineTo(x + 6, y - 14); }
        else { ctx.moveTo(x - 16, y); ctx.lineTo(x - 4, y - 8); ctx.lineTo(x + 16, y); }
        ctx.stroke();
      }

      const slab = (x: number, y: number, bw: number, bh: number, fill: string) => { ctx.fillStyle = fill; ctx.fillRect(x, y - bh, bw, bh); };
      const grow = (x: number) => { ctx.save(); ctx.translate(x, GROUND); ctx.scale(1.35, 1.35); ctx.translate(-x, -GROUND); };
      const pool = (x: number, color: string) => { ctx.save(); ctx.translate(x, GROUND + 14); ctx.scale(1, 0.22); ctx.globalAlpha = 0.45; const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 230); g.addColorStop(0, color); g.addColorStop(1, "rgba(0,0,0,0)"); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, 230, 0, Math.PI * 2); ctx.fill(); ctx.restore(); };
      pool(FROM, attacker.color); pool(TO, defender.color);
      // Staging ground.
      grow(FROM);
      slab(FROM - 130, GROUND + 14, 260, 14, "#0f172a");
      slab(FROM - 60, GROUND, 120, 60, "#1e293b"); slab(FROM - 4, GROUND - 60, 8, 70, attacker.color);

      ctx.restore();

      // The base under attack, with the works it really has.
      grow(TO);
      ctx.globalAlpha = lost ? 0.55 : 1;
      slab(TO - 90, GROUND, 180, 90, "#1e293b"); slab(TO - 50, GROUND - 90, 100, 60, "#334155"); slab(TO - 4, GROUND - 150, 8, 70, defender.color);
      for (let i = 0; i < 5; i++) slab(TO - 74 + i * 32, GROUND - 40, 16, 16, lost ? "#0f172a" : defender.color);
      if (walls > 0) for (let i = -5; i <= 5; i++) slab(TO + i * 34 - 16, GROUND + 26, 32, 40 + Math.min(walls, 6) * 7 + (i % 2 ? 0 : 12), "#475569");
      for (let i = 0; i < Math.min(turrets, 6); i++) {
        const x = TO - 190 - (i % 3) * 62, y = GROUND + 30 + Math.floor(i / 3) * 52;
        slab(x - 18, y, 36, 24, "#334155");
        ctx.strokeStyle = defender.color; ctx.lineWidth = 8;
        ctx.beginPath(); ctx.moveTo(x, y - 24); ctx.lineTo(x - 34, y - 50); ctx.stroke();
      }
      ctx.globalAlpha = 1;
      if (shields > 0 && !lost) {
        const struck = beat === "brace" || beat === "impact";
        ctx.strokeStyle = defender.color; ctx.lineWidth = 3 + Math.min(shields, 4) * 2 + (struck ? 6 : 0);
        ctx.fillStyle = defender.color;
        ctx.globalAlpha = struck ? 0.3 : 0.12; ctx.beginPath(); ctx.arc(TO, GROUND, 250, Math.PI, 0); ctx.fill();
        ctx.globalAlpha = 0.8; ctx.stroke(); ctx.globalAlpha = 1;
      }
      ctx.restore();

      // The strike: one craft per committed troop. After the blast they hold the ground, or pull out.
      const k = hit ? 1 : Math.min(1, Math.max(0, travel));
      for (let i = 0; i < Math.min(10, Math.max(1, troops)); i++) {
        const lane = (i % 5) - 2, lag = Math.floor(i / 5) * 0.05 + seeded(i) * 0.03;
        const back = held ? Math.min(0.8, age * 0.35 + 0.15) : 0;
        const flying = craftAt(Math.max(0, k - lag - back), lane), settle = lost ? Math.min(1, age / 0.8) : 0;
        const at = { x: flying.x - settle * 60, y: flying.y + (GROUND + 44 + lane * 16 - flying.y) * settle }, bob = Math.sin(t * 3 + i) * 3 * (1 - settle);
        const trail = craftAt(Math.max(0, k - lag - back - 0.06), lane);
        if (!hit) { ctx.strokeStyle = attacker.color; ctx.globalAlpha = 0.45; ctx.lineWidth = 6; ctx.beginPath(); ctx.moveTo(trail.x, trail.y + bob); ctx.lineTo(at.x, at.y + bob); ctx.stroke(); ctx.globalAlpha = 1; }
        const face = held ? -1 : 1;
        ctx.fillStyle = attacker.color;
        ctx.beginPath(); ctx.moveTo(at.x + 36 * face, at.y + bob); ctx.lineTo(at.x - 25 * face, at.y - 18 + bob); ctx.lineTo(at.x - 11 * face, at.y + bob); ctx.lineTo(at.x - 25 * face, at.y + 18 + bob); ctx.fill();
      }

      // Blast and exchange of fire.
      // Only the recorded impact explodes; an exchange of fire has no record of its own.
      if (beat === "impact") {
        {
          const i = 0, p = still ? 0.5 : Math.min(1, age / 0.9), x = TO - 90, y = GROUND - 100;
          const r = 210 * (0.25 + p);
          const fire = ctx.createRadialGradient(x, y, 0, x, y, r);
          fire.addColorStop(0, `rgba(254,243,199,${1 - p})`); fire.addColorStop(0.45, `rgba(249,115,22,${0.8 * (1 - p)})`); fire.addColorStop(1, "rgba(127,29,29,0)");
          ctx.fillStyle = fire; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = `rgba(253,224,71,${1 - p})`;
          for (let j = 0; j < 14; j++) { const a = seeded(j + i * 20) * Math.PI * 2, d = p * r * 1.3; ctx.fillRect(x + Math.cos(a) * d, y + Math.sin(a) * d + p * p * 60, 5, 5); }
        }
      }
      // Smoke over a base that fell.
      if (lost) for (let i = 0; i < 14; i++) {
        const p = (seeded(i) + t * 0.12) % 1;
        ctx.fillStyle = `rgba(100,116,139,${0.5 * (1 - p)})`;
        ctx.beginPath(); ctx.arc(TO - 80 + seeded(i + 9) * 160 + p * 60, GROUND - 90 - p * 320, 24 + p * 60, 0, Math.PI * 2); ctx.fill();
      }
      if (!still) frame = requestAnimationFrame(draw);
    };
    draw(performance.now());
    if (!still) return () => cancelAnimationFrame(frame);
    // With motion reduced, redraw only as the state changes.
    const tick = setInterval(() => draw(0), 1_000);
    return () => clearInterval(tick);
  }, [still, biome, turrets, shields, walls, troops, attacker.color, defender.color]);

  return (
    <div className="relative h-full w-full overflow-hidden rounded" role="img" aria-label={`${attacker.name} against ${defender.name}`} data-testid="battle-stage" data-beat={beat ?? "underway"}>
      <canvas ref={canvas} className="block h-full w-full" />
      <StageLabels {...{ attacker, defender, fortLevels, biome, beat, outcome }} />
    </div>
  );
}

/** Names, powers, fortification level and the result, over either picture. */
export function StageLabels({ attacker, defender, fortLevels, biome = "plains", beat, outcome }: Pick<BattleStageProps, "attacker" | "defender" | "fortLevels" | "biome" | "beat" | "outcome">) {
  const done = beat === "resolve" || beat === "aftermath";
  const plate = (side: BattleStageProps["attacker"], faded: boolean) => (
    <div className={`rounded border-l-4 bg-slate-950/80 px-3 py-1 ${faded ? "opacity-75" : ""}`} style={{ borderColor: side.color }}>
      {side.role && <p className="font-mono text-[10px] uppercase tracking-widest text-slate-300">{side.role}</p>}
      <p className="font-display text-sm uppercase tracking-wider">{side.name}</p>
      {side.power === null ? <p className="text-xs text-slate-300">strength unknown</p> : <p className="font-mono text-2xl" style={{ color: side.color }}>{side.power.toFixed(1)}</p>}
    </div>
  );
  return (
    <div className="pointer-events-none absolute inset-0">
      <div className="absolute left-3 top-3">{plate(attacker, done && outcome === "defender_wins")}</div>
      <div className="absolute right-3 top-3 text-right">{plate(defender, done && outcome === "attacker_wins")}</div>
      {fortLevels > 0 && <p className="absolute right-3 top-[7.25rem] font-mono text-[11px] text-slate-200" data-testid="battle-stage-forts">fortifications L{fortLevels}</p>}
      <p className="absolute right-3 top-[6.25rem] font-mono text-[11px] uppercase tracking-widest text-slate-200">{biome === "unrecorded" ? "terrain not recorded" : biome}</p>
      {done && outcome && (
        <p className="absolute inset-x-0 top-20 text-center sm:top-5 font-display text-5xl font-bold tracking-[0.3em] drop-shadow-lg motion-safe:animate-in motion-safe:zoom-in-50" style={{ color: outcome === "attacker_wins" ? attacker.color : defender.color }}>
          {outcome === "attacker_wins" ? "BREAKTHROUGH" : "DEFENCE HELD"}
        </p>
      )}
    </div>
  );
}
