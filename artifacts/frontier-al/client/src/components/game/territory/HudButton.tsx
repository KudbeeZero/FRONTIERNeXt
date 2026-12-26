/** One button of the bottom row. */
import { cn } from "@/lib/utils";

export function HudButton({
  label,
  active,
  attention,
  onClick,
  testid,
  children,
}: {
  label: string;
  active: boolean;
  attention?: boolean;
  onClick: () => void;
  testid: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      data-testid={testid}
      aria-pressed={active}
      className={cn(
        "flex h-10 items-center gap-1.5 rounded-full border bg-card/95 px-3 font-display text-[11px] uppercase tracking-wider shadow-lg backdrop-blur",
        active ? "border-cyan-400 text-cyan-200" : "border-border text-foreground hover:border-cyan-500/60",
        attention && "animate-pulse border-amber-400 text-amber-300",
      )}
    >
      {children}
      {label}
    </button>
  );
}
