export type ThemePreference = "light" | "dark";

/** Old or missing preferences use Light so existing users keep the current appearance. */
export function normalizeThemePreference(value: unknown): ThemePreference {
  return value === "dark" ? "dark" : "light";
}
