import type { CardDesign } from "@/lib/card-design";

type SkinPalette = Pick<CardDesign, "pattern" | "borderGradient" | "bgGradient" | "accent" | "accentAlt" | "text" | "glow" | "shine">;

type CardSkin = {
  id: string;
  name: string;
  reward?: { code: string; tier: number; description: string };
  palette?: SkinPalette;
};

export const CARD_SKINS: readonly CardSkin[] = [
  { id: "classic", name: "Классика" },
  {
    id: "neon-streak", name: "Неоновая серия",
    reward: { code: "ranked_daily_streak", tier: 1, description: "30 дней подряд сыграть хотя бы по одному рейтинговому матчу" },
    palette: {
      pattern: "cosmos", borderGradient: ["#e0bbff", "#a855f7", "#5b21b6"],
      bgGradient: ["#3c1358", "#1b123c", "#100b26"], accent: "#f0d8ff", accentAlt: "#c084fc",
      text: "#faf5ff", glow: "#a855f766", shine: "#e9d5ff40",
    },
  },
  {
    id: "golden-mvp", name: "Золотой MVP",
    reward: { code: "mvp", tier: 2, description: "Стать MVP три раза за сезон" },
    palette: {
      pattern: "gold", borderGradient: ["#fff2a8", "#f4b741", "#a45113"],
      bgGradient: ["#533016", "#2e190f", "#180e09"], accent: "#ffdf83", accentAlt: "#fbbf24",
      text: "#fff8e8", glow: "#f59e0b70", shine: "#fde68a50",
    },
  },
  {
    id: "academy", name: "Академия",
    reward: { code: "perfectionist", tier: 1, description: "Получить пять «отлично» за домашки за сезон" },
    palette: {
      pattern: "wire", borderGradient: ["#c2fff3", "#39c7ad", "#116d65"],
      bgGradient: ["#103f3c", "#102c30", "#081b20"], accent: "#a7ffeb", accentAlt: "#5eead4",
      text: "#effefa", glow: "#2dd4bf66", shine: "#99f6e440",
    },
  },
];

export const CLASSIC_SKIN = "classic";

export function canSelectCardSkin(skinId: string, unlocked: readonly string[]) {
  return CARD_SKINS.some((skin) => skin.id === skinId && (!skin.reward || unlocked.includes(skin.id)));
}
