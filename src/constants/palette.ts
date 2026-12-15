import { createContext, useContext } from "react";

export interface AppPalette {
  mode: "light" | "dark";
  background: string;
  card: string;
  cardMuted: string;
  border: string;
  text: string;
  textSecondary: string;
  textMuted: string;
  primary: string;
  primarySoft: string;
  success: string;
  successSoft: string;
  warning: string;
  warningSoft: string;
  danger: string;
  dangerSoft: string;
  tabBar: string;
  accent: string;
  accentHover: string;
  accentText: string;
  hero: string;
  heroText: string;
  heroAccent: string;
  heroDanger: string;
  heroWarning: string;
}

export const PALETTE: AppPalette = {
  mode: "light",
  background: "#FFFFFF",
  card: "#FFFFFF",
  cardMuted: "#F1F4ED",
  border: "#E9EEE4",
  text: "#171717",
  textSecondary: "#62675E",
  textMuted: "#777D72",
  primary: "#285900",
  primarySoft: "#EDF5E5",
  success: "#4F8700",
  successSoft: "#EFF8E6",
  warning: "#9A6500",
  warningSoft: "#FFF6E4",
  danger: "#B83E3E",
  dangerSoft: "#FFF0EE",
  tabBar: "#FFFFFF",
  accent: "#285900",
  accentHover: "#214900",
  accentText: "#FFFFFF",
  hero: "#285900",
  heroText: "#FFFFFF",
  heroAccent: "#9BE348",
  heroDanger: "#FFD7D1",
  heroWarning: "#FFE4A8",
};

export const DARK_PALETTE: AppPalette = {
  mode: "dark",
  background: "#0C0D0A",
  card: "#1B2019",
  cardMuted: "#20251E",
  border: "#30372D",
  text: "#F5F6F0",
  textSecondary: "#949CA3",
  textMuted: "#747B83",
  primary: "#8C9967",
  primarySoft: "#2A3023",
  success: "#8FCB62",
  successSoft: "#26331F",
  warning: "#E2C3B3",
  warningSoft: "#372A23",
  danger: "#D97868",
  dangerSoft: "#38221F",
  tabBar: "#151812",
  accent: "#A6D957",
  accentHover: "#B6E56C",
  accentText: "#18210F",
  hero: "#151812",
  heroText: "#F5F6F0",
  heroAccent: "#A6D957",
  heroDanger: "#D97868",
  heroWarning: "#E2C3B3",
};

export const PALETTES: Record<"light" | "dark", AppPalette> = {
  light: PALETTE,
  dark: DARK_PALETTE,
};

export const ThemeModeContext = createContext<"light" | "dark">("light");

export function useThemeMode(): "light" | "dark" {
  return useContext(ThemeModeContext);
}

export function useAppPalette(): AppPalette {
  return PALETTES[useContext(ThemeModeContext)];
}
