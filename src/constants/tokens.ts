/**
 * AttendanceOS shared UI design tokens.
 * Keeps spacing, radii, typography, and control sizing consistent across screens.
 */
export const SPACING = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
} as const;

export const RADII = {
  badge: 8,
  input: 12,
  button: 12,
  card: 16,
  sheet: 20,
  pill: 999,
} as const;

export const CONTROL_HEIGHT = {
  button: 48,
  buttonCompact: 42,
  input: 46,
  iconButton: 38,
} as const;

export const ICON_SIZE = {
  sm: 16,
  md: 20,
  tab: 21,
  lg: 22,
} as const;

export const TYPOGRAPHY = {
  sectionTitle: {
    fontSize: 16,
    fontWeight: "700" as const,
    letterSpacing: -0.2,
  },
  cardTitle: {
    fontSize: 15,
    fontWeight: "700" as const,
  },
  rowTitle: {
    fontSize: 14,
    fontWeight: "600" as const,
  },
  body: {
    fontSize: 13,
    lineHeight: 18,
  },
  caption: {
    fontSize: 12,
    lineHeight: 16,
  },
  badge: {
    fontSize: 11,
    fontWeight: "700" as const,
  },
} as const;
