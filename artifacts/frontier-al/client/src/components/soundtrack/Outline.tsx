/** The measured loudness of a piece, drawn as its outline. With `onSeek` it is also the way through the piece. */
import { memo, useId } from "react";
import { cn } from "@/lib/utils";
import { clock } from "./album";

const Bars = memo(({ shape }: { shape: readonly number[] }) => <path d={shape.map((v, i) => { const h = Math.max(1.5, v * 0.48); return `M${i + 0.5} ${50 - h}V${50 + h}`; }).join("")} strokeWidth={0.62} stroke="currentColor" />);

export function Outline({ shape, title, at = 0, seconds, onSeek, className }: { shape: readonly number[]; title: string; at?: number; seconds: number; onSeek?: (s: number) => void; className?: string }) {
  const id = useId(), n = shape.length || 1, done = seconds ? (at / seconds) * n : 0;
  return (
    <div className={cn("relative", className)}>
      <svg viewBox={`0 0 ${n} 100`} preserveAspectRatio="none" className="h-full w-full" aria-hidden>
        <clipPath id={id}><rect x={0} y={0} width={done} height={100} /></clipPath>
        <g className="text-white/30"><Bars shape={shape} /></g>
        <g className="text-[color:var(--ink,#f4d9a0)]" clipPath={`url(#${id})`}><Bars shape={shape} /></g>
      </svg>
      {onSeek && <input type="range" min={0} max={Math.floor(seconds)} step={1} value={Math.floor(at)} onChange={(e) => onSeek(Number(e.target.value))} aria-label={`Position in ${title}`} aria-valuetext={`${clock(at)} of ${clock(seconds)}`} data-testid="seek"
        className="absolute inset-0 h-full w-full cursor-pointer appearance-none rounded bg-transparent opacity-0 focus-visible:opacity-40" />}
    </div>
  );
}
