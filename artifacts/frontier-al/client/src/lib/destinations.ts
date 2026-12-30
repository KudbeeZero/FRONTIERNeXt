/**
 * The places of the game. Each is one large window over the planet, with its own title, colour and sections.
 * The five entries of the menu (lib/railTabs) each lead to one of them.
 */
import type { RailTab } from "@/lib/panelNav";
import { RAIL_GROUPS, RAIL_TABS, groupOfTab } from "@/lib/railTabs";

/** Parts of the Command Headquarters that belong to the "commander" tab. Academy and Armory are tabs of their own. */
export type HqSection = "overview" | "officers" | "doctrine";

/** Rooms of the War Room place. They share its one tab, as the Headquarters does. */
export type WarSection = "room" | "table" | "front";

export type PlaceTheme = "command" | "academy" | "armory" | "war" | "market" | "world" | "land";

export interface PlaceSection {
  id: string;
  label: string;
  help: string;
  tab: RailTab;
  hq?: HqSection;
  war?: WarSection;
  testId: string;
}

interface Place { title: string; theme: PlaceTheme }
const PLACES: Record<string, Place> = {
  land: { title: "My Land", theme: "land" },
  battle: { title: "War Room", theme: "war" },
  commander: { title: "Command Headquarters", theme: "command" },
  market: { title: "Marketplace", theme: "market" },
  world: { title: "World Intelligence", theme: "world" },
};

/** One accent per place. Warnings, errors and success keep their own colours everywhere. */
export const THEME_ACCENT: Record<PlaceTheme, string> = {
  command: "#7dd3fc", academy: "#a5b4fc", armory: "#f0b060", war: "#ff8a6b", market: "#e7c777", world: "#7cc4ff", land: "#74d99f",
};

const HQ: readonly PlaceSection[] = [
  { id: "overview", label: "Overview", help: "Your commander, your forces and what to do next.", tab: "commander", hq: "overview", testId: "rail-tab-commander" },
  { id: "officers", label: "Officers", help: "Who serves under your commander and who is free.", tab: "commander", hq: "officers", testId: "hq-tab-officers" },
  { id: "academy", label: "Academy", help: "Short lessons on how to play.", tab: "university", testId: "rail-tab-university" },
  { id: "armory", label: "Armory", help: "Unlock, upgrade and equip your weapons.", tab: "armory", testId: "rail-tab-armory" },
  { id: "doctrine", label: "Doctrine", help: "How your commander thinks, and what they remember.", tab: "commander", hq: "doctrine", testId: "hq-tab-doctrine" },
];

const WAR: readonly PlaceSection[] = [
  { id: "war-room", label: "War Room", help: "Who is attacking whom, and which plots you could attack.", tab: "battles", war: "room", testId: "rail-tab-battles" },
  { id: "war-table", label: "War Table", help: "Plan one attack: the objective, your forces, and what it would cost.", tab: "battles", war: "table", testId: "war-tab-table" },
  { id: "battlefront", label: "Battlefront", help: "Your battles, your defences and how past battles ended.", tab: "battles", war: "front", testId: "war-tab-front" },
];

export function sectionsOf(groupId: string): readonly PlaceSection[] {
  if (groupId === "battle") return WAR;
  if (groupId === "commander") return HQ;
  const group = RAIL_GROUPS.find((g) => g.id === groupId);
  return (group?.tabs ?? []).map((tab) => {
    const t = RAIL_TABS.find((x) => x.id === tab)!;
    return { id: tab, label: t.label, help: t.help, tab, testId: `rail-tab-${tab}` };
  });
}

export interface OpenPlace {
  id: string;
  title: string;
  theme: PlaceTheme;
  sections: readonly PlaceSection[];
  current: PlaceSection;
}

export function placeOf(tab: RailTab, hq: HqSection = "overview", war: WarSection = "room"): OpenPlace {
  const group = groupOfTab(tab);
  const place = PLACES[group.id];
  const sections = sectionsOf(group.id);
  const current = sections.find((s) => s.tab === tab && (s.hq === undefined || s.hq === hq) && (s.war === undefined || s.war === war)) ?? sections[0];
  const theme = current.id === "academy" ? "academy" : current.id === "armory" ? "armory" : place.theme;
  const title = current.id === "academy" ? "Commander Academy" : current.id === "armory" ? "Armory" : current.war ? current.label : place.title;
  return { id: group.id, title, theme, sections, current };
}
