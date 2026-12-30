/**
 * FRONTIER's own rank marks: a shield plate that fills as a career goes on. Junior officers carry bars, field officers a planet
 * with orbits, generals a crown of points. Drawn here, so they stay sharp at any size and need no download.
 */
import { rankOf } from "@shared/officers";
import { cn } from "@/lib/utils";

const PLATE = "M24 2 43 9v15c0 11-8 18-19 22C13 42 5 35 5 24V9z";
export function RankInsignia({ rank, className }: { rank: number; className?: string }) {
  const r = rankOf(rank), tone = r.id < 3 ? "#cbd5e1" : r.id < 6 ? "#f0c674" : "#fde68a";
  const bars = r.id < 3 ? r.id + 1 : 0, orbits = r.id >= 3 && r.id < 6 ? r.id - 2 : 0, points = r.id >= 6 ? r.id - 5 : 0;
  return (
    <svg viewBox="0 0 48 48" role="img" aria-label={`${r.name} insignia`} className={cn("shrink-0", className)}>
      <path d={PLATE} fill={r.id < 3 ? "#0f1c33" : r.id < 6 ? "#2a2110" : "#33240a"} stroke={tone} strokeWidth="2" strokeLinejoin="round" />
      {Array.from({ length: bars }, (_, i) => <path key={i} d={`M13 ${31 - i * 8} 24 ${26 - i * 8} 35 ${31 - i * 8}`} fill="none" stroke={tone} strokeWidth="3.4" strokeLinejoin="round" strokeLinecap="round" />)}
      {orbits > 0 && <><circle cx="24" cy="23" r="5.5" fill={tone} />{Array.from({ length: orbits }, (_, i) => <ellipse key={i} cx="24" cy="23" rx="13" ry="4.6" fill="none" stroke={tone} strokeWidth="1.7" transform={`rotate(${[-24, 36, 90][i]} 24 23)`} />)}</>}
      {points > 0 && <><path d="M12 33h24" stroke={tone} strokeWidth="2.6" strokeLinecap="round" />{Array.from({ length: points }, (_, i) => { const x = 24 + (i - (points - 1) / 2) * 7.4; return <path key={i} d={`M${x} 13l3 7.5-3 7.5-3-7.5z`} fill={tone} />; })}</>}
    </svg>
  );
}

/** A qualification: one ring per level, filled as it is mastered. */
export function QualEmblem({ level, letter, className }: { level: number; letter: string; className?: string }) {
  const on = level > 0;
  return (
    <svg viewBox="0 0 48 48" aria-hidden className={cn("shrink-0", className)}>
      <path d="M24 3 42 13.5v21L24 45 6 34.5v-21z" fill={on ? "#12243f" : "none"} stroke={on ? "#93c5fd" : "#64748b"} strokeWidth="2" strokeDasharray={on ? undefined : "4 4"} />
      <text x="24" y="27" textAnchor="middle" fontSize="13" fontWeight="700" fill={on ? "#e0f2fe" : "#94a3b8"}>{letter}</text>
      {Array.from({ length: 5 }, (_, i) => <rect key={i} x={12.5 + i * 4.9} y="32" width="3.4" height="3.4" rx="0.8" fill={i < level ? "#fcd34d" : "#334155"} />)}
    </svg>
  );
}
