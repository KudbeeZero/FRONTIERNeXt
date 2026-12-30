import { useState } from "react";
import { cn } from "@/lib/utils";

/** Pictures are rendered from models by script/weapon-art; the drawing of its kind stands in for a weapon without one. */
export const weaponPicture = (id: string) => `/images/weapons/catalog/${id}.webp`;

export function WeaponArt({ id, category, className, dim }: { id: string; category: string; className?: string; dim?: boolean }) {
  const [missing, setMissing] = useState<string | null>(null);
  return (
    <span className={cn("block shrink-0 overflow-hidden rounded-lg bg-[#0a0d14]", className)}>
      <img src={missing === id ? `/images/weapons/${category}.png` : weaponPicture(id)} alt="" width={800} height={600} loading="lazy" decoding="async" onError={() => setMissing(id)} className={cn("h-full w-full object-cover", dim && "opacity-60 saturate-[.35]")} />
    </span>
  );
}
