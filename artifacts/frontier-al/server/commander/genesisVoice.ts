import type { Archetype } from "@shared/commanderGenesis";
import { ARCHETYPE_SPECIALIZATIONS } from "@shared/commanderGenesis";

const DOCTRINE_LINES: Readonly<Record<Archetype, string>> = {
  sentinel: "Bastion Ward doctrine: protect the confirmed line.",
  phantom: "Veil Recon doctrine: verify the signal before committing.",
  reaper: "Spearpoint doctrine: commit only to a confirmed opening.",
  architect: "Worldshaper doctrine: secure the systems behind the next move.",
  diplomat: "Meridian Accord doctrine: preserve options and align allies.",
};

/** Add a deterministic voice cue while retaining every authoritative game fact. */
export function applyDoctrineVoice(lines: readonly string[], archetype: Archetype | null): string[] {
  if (!archetype) return [...lines];
  const specialization = ARCHETYPE_SPECIALIZATIONS[archetype];
  return [`${specialization} / ${DOCTRINE_LINES[archetype]}`, ...lines];
}
