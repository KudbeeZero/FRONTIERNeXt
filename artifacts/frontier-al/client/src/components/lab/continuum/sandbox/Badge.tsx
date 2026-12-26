import type { ShadowVerdict } from "@shared/continuumShadow";
import { cn } from "@/lib/utils";

const WORD: Record<ShadowVerdict, string> = { equal: "Equal", rounding: "Rounding", different: "Different", missing: "No engine answer" };
const TONE: Record<ShadowVerdict, string> = { equal: "border-emerald-500/60 text-emerald-300", rounding: "border-sky-500/60 text-sky-300", different: "border-red-500/70 text-red-300", missing: "border-border text-muted-foreground" };

export const Badge = ({ verdict }: { verdict: ShadowVerdict }) => <span data-verdict={verdict} className={cn("rounded border px-1.5 py-0.5 text-[10px] uppercase", TONE[verdict])}>{WORD[verdict]}</span>;
