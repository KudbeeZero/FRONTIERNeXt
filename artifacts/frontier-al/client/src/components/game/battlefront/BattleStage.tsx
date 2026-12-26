/** The picture of one battle. It draws what it is told: how far the strike is, and which recorded beat is playing. */
import type { BattleBeatKind } from "@shared/battle-sequence";

export interface BattleStageProps {
  attacker: { name: string; color: string; power: number };
  defender: { name: string; color: string; power: number };
  /** 0 to 1 along the way from the attacker to the defender. */
  travel: number;
  /** Null while the battle is still running: nothing after transit has happened yet. */
  beat: BattleBeatKind | null;
  fortLevels: number;
  outcome: "attacker_wins" | "defender_wins" | null;
}

const FROM = { x: 130, y: 250 }, TO = { x: 670, y: 250 }, TOP = 40;
const onArc = (k: number) => ({ x: FROM.x + (TO.x - FROM.x) * k, y: (1 - k) * (1 - k) * FROM.y + 2 * (1 - k) * k * TOP + k * k * TO.y });
const AFTER_IMPACT: BattleBeatKind[] = ["impact", "clash", "swing", "resolve", "aftermath"];

export function BattleStage({ attacker, defender, travel, beat, fortLevels, outcome }: BattleStageProps) {
  const at = onArc(Math.min(1, Math.max(0, travel)));
  const hit = !!beat && AFTER_IMPACT.includes(beat);
  const done = beat === "resolve" || beat === "aftermath";
  const lost = done && outcome === "attacker_wins", held = done && outcome === "defender_wins";
  return (
    <svg viewBox="0 0 800 360" className="h-full w-full" role="img" aria-label={`${attacker.name} against ${defender.name}`} data-testid="battle-stage" data-beat={beat ?? "underway"}>
      <path d={`M ${FROM.x} ${FROM.y} Q ${(FROM.x + TO.x) / 2} ${TOP} ${TO.x} ${TO.y}`} fill="none" stroke={attacker.color} strokeOpacity={0.45} strokeWidth={2} strokeDasharray="8 8" />
      <line x1={20} x2={780} y1={292} y2={292} stroke="#1e3a5f" />
      {[[FROM, attacker], [TO, defender]].map(([p, side], i) => {
        const at2 = p as typeof FROM, s = side as BattleStageProps["attacker"];
        return (
          <g key={i} opacity={(i === 0 && held) || (i === 1 && lost) ? 0.4 : 1}>
            <polygon points={[0, 60, 120, 180, 240, 300].map((a) => `${at2.x + 46 * Math.cos((a * Math.PI) / 180)},${at2.y + 30 * Math.sin((a * Math.PI) / 180)}`).join(" ")} fill={s.color} fillOpacity={0.18} stroke={s.color} strokeWidth={2} />
            <text x={at2.x} y={318} textAnchor="middle" fill="#e2e8f0" fontSize={15}>{s.name}</text>
            <text x={at2.x} y={342} textAnchor="middle" fill={s.color} fontSize={20} fontFamily="monospace">{s.power.toFixed(1)}</text>
          </g>
        );
      })}
      {fortLevels > 0 && beat !== "aftermath" && (
        <g stroke={defender.color} fill="none" data-testid="battle-stage-forts">
          <path d={`M ${TO.x - 72} ${TO.y + 14} A 72 72 0 0 1 ${TO.x + 72} ${TO.y + 14}`} strokeWidth={beat === "brace" || beat === "impact" ? 5 : 2} strokeOpacity={0.75} />
          <text x={TO.x} y={TO.y - 80} textAnchor="middle" stroke="none" fill="#94a3b8" fontSize={12}>fortifications L{fortLevels}</text>
        </g>
      )}
      {!hit && <g><circle cx={at.x} cy={at.y} r={16} fill={attacker.color} fillOpacity={0.25} className="motion-safe:animate-pulse" /><circle cx={at.x} cy={at.y} r={6} fill={attacker.color} /></g>}
      {(beat === "impact" || beat === "clash") && <g className="motion-safe:animate-pulse"><circle cx={TO.x} cy={TO.y} r={beat === "impact" ? 56 : 40} fill="#f97316" fillOpacity={0.45} /><circle cx={TO.x} cy={TO.y} r={22} fill="#fde68a" fillOpacity={0.8} /></g>}
      {done && outcome && (
        <text x={400} y={140} textAnchor="middle" fontSize={34} letterSpacing={6} fill={outcome === "attacker_wins" ? attacker.color : defender.color} className="font-display motion-safe:animate-in motion-safe:zoom-in-50">
          {outcome === "attacker_wins" ? "BREAKTHROUGH" : "DEFENCE HELD"}
        </text>
      )}
    </svg>
  );
}
