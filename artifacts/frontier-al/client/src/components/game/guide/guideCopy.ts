/** Words for the first-game guide. Every number is read from the rules the server enforces. */
import { BASELINE_CONCURRENT_ATTACKS } from "@shared/personalCommander";
import { BUILDING_INFO, buildSeconds, capacityOf, costOf, describeCost, type BuildingType } from "@shared/territory";
import { ALPHA_MODE } from "@/lib/devSession";
import type { GuideFacts, GuideStep } from "@shared/onboarding";

export interface StepCopy {
  chapter: string;
  title: string;
  /** What to do and why, in a sentence or two. */
  lines: string[];
  /** Said instead of `lines` once the player stands in the place the objective is about. */
  inPlace?: string[];
  /** The longer explanation, opened by the player. */
  more?: string[];
  /** Shown when the objective is already done. */
  done: string;
}

const building = (type: BuildingType) => `Costs ${describeCost(costOf(type, 1))}. Ready in ${buildSeconds(type, 1)} seconds.`;

export function stepCopy(step: GuideStep, f: GuideFacts, commander: string | null): StepCopy {
  const t = f.overview.territories[0];
  const who = commander ?? "Your Commander";
  switch (step) {
    case "explore":
      return {
        chapter: "Landfall", title: "Survey the planet",
        lines: ["Every hex is a plot someone can own. Drag to turn the planet, zoom in, and pick a plot to see its terrain and owner."],
        done: "You have looked around.",
      };
    case "claim":
      return {
        chapter: "Landfall", title: "Claim your first territory",
        lines: ["Your first plot is free."],
        more: [
          "Terrain decides what it is good at. Mountains hold the most iron, deserts the most fuel, water the most crystal, plains the best farmland.",
        ],
        done: t ? `Plot #${t.plotId} is yours.` : "Claimed.",
      };
    case "base":
      return {
        chapter: "Foothold", title: "Get to know your base",
        lines: [`${t ? `Plot #${t.plotId} is ${t.terrain.biome} terrain. ` : ""}Six buildings, one built at a time.`],
        more: [
          "The Headquarters caps the level of all the others.",
          `What it produces waits in storage until you collect it. When storage is full (${t?.capacity ?? capacityOf({})} of each for now), production stops.`,
        ],
        done: "You know your base.",
      };
    case "resources":
      return { chapter: "Foothold", title: "Five resources, five jobs", lines: ["Each one comes from a building and pays for others."], done: "You know the resources." };
    case "headquarters":
      return {
        chapter: "Foothold", title: "Build the Headquarters",
        lines: ["Nothing else can be built without it.", building("headquarters")],
        more: ["It also gives your first power and more storage, and its level caps every other building."],
        done: "The Headquarters stands.",
      };
    case "mine":
      return {
        chapter: "Foothold", title: "Build a Mine",
        lines: ["Iron goes into every building you will ever make.", building("mine")],
        more: [BUILDING_INFO.mine.description],
        done: "The Mine is working.",
      };
    case "collect":
      return {
        chapter: "Foothold", title: "Collect your first production",
        lines: ["Your Mine is producing. Bring the goods into your stores."],
        more: ["Your base keeps working while you are away. Come back, collect, and spend it on the next building."],
        done: "Your first production is in.",
      };
    case "commander":
      return {
        inPlace: f.commanderNamed
          ? ["This is your Headquarters. Officers, Academy and Armory are the buttons along the bottom: look into any of them, your place here is kept."]
          : undefined,
        chapter: "Command", title: f.commanderNamed ? `${who} and their officers` : "Give your Commander a name",
        lines: f.commanderNamed
          ? [
              `${who} can lead ${BASELINE_CONCURRENT_ATTACKS === 1 ? "one attack at a time" : `${BASELINE_CONCURRENT_ATTACKS} attacks at a time`}, and rests for 12 hours after each.`,
            ]
          : ["It is free, takes a moment, and you need one to launch an attack."],
        more: ["Officers let you do more at once. They are optional, and you never need one to play. Lessons are short and free. The Armory holds your weapons, and is next to the Academy here."],
        done: "You have met your command.",
      };
    case "battle":
      return {
        inPlace: ["Every battle and every attack on you is listed here, with the time it is decided. You do not need to fight now."],
        chapter: "Command", title: "Know your defences",
        lines: ["Nobody expects you to fight today. The War Room shows who is attacking whom."],
        more: [
          "Your base shows how well it is defended.",
          "When you do attack, you choose the target and what to send, and confirm before anything is launched.",
        ],
        done: "You know where battles happen.",
      };
    case "market":
      return {
        inPlace: ["Here you swap resources with other players. Trading is optional, and nothing is bought until you confirm it."],
        chapter: "Command", title: "Trade and the economy",
        lines: ["Short of something? Trade swaps resources with other players."],
        more: [
          "ASCEND is the game's own token. Your land earns it over time.",
          ALPHA_MODE ? "In this test more land is free too, and taking it is always your choice." : "More land costs ALGO, and buying it is always your choice. You can play on with the plot you have.",
        ],
        done: "You know the market.",
      };
    case "next":
      return { chapter: "Your campaign", title: "The frontier is yours", lines: [], done: "Your campaign is under way." };
  }
}
