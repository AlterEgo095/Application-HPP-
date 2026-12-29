/**
 * HPP Design Tokens — Phase 8J "Ultra Designer".
 *
 * Source de vérité : docs/PHASE_8J_DESIGN_DIRECTION.md
 * - navy-500 #1B3A6B (ancre logo, 11.3:1 sur blanc)
 * - red-500  #E63946 (accent logo, 4.17:1 — jamais en corps de texte sur blanc)
 *
 * Les variables CSS correspondantes sont définies dans src/app/globals.css.
 * Ce module sert de référence typée pour les composants et les charts.
 */

export const navy = {
  50: "#F0F4FA",
  100: "#DCE5F4",
  200: "#B8CBE8",
  300: "#8AA9D4",
  400: "#5C87BF",
  500: "#1B3A6B",
  600: "#16305A",
  700: "#122648",
  800: "#0E1C36",
  900: "#0A1224",
} as const;

export const red = {
  50: "#FEF2F2",
  100: "#FDE4E6",
  200: "#FBC9CC",
  300: "#F7A3A8",
  400: "#F27B83",
  500: "#E63946",
  600: "#C92E3A",
  700: "#A8252E",
  800: "#871D24",
  900: "#66161B",
} as const;

export const gray = {
  50: "#F9FAFB",
  100: "#F3F4F6",
  200: "#E5E7EB",
  300: "#D1D5DB",
  400: "#9CA3AF",
  500: "#6B7280",
  600: "#4B5563",
  700: "#374151",
  800: "#1F2937",
  900: "#111827",
} as const;

export const semantic = {
  success: { DEFAULT: "#10B981", text: "#047857", bg: "#ECFDF5", border: "#A7F3D0" },
  warning: { DEFAULT: "#F59E0B", text: "#B45309", bg: "#FFFBEB", border: "#FDE68A" },
  danger: { DEFAULT: "#DC2626", text: "#B91C1C", bg: "#FEF2F2", border: "#FECACA" },
  info: { DEFAULT: "#3B82F6", text: "#1D4ED8", bg: "#EFF6FF", border: "#BFDBFE" },
} as const;

export const dark = {
  bg: "#0A0E1A",
  card: "#131A2B",
  elevated: "#1E2537",
  border: "#2A3348",
  textPrimary: "#F1F5F9",
  textSecondary: "#94A3B8",
  brand: "#2E65A9",
  accent: "#D63842",
} as const;

export const typography = {
  display: { size: "3rem", lineHeight: 1.1, tracking: "-0.02em", weight: 700 },
  h1: { size: "2.25rem", lineHeight: 1.15, tracking: "-0.02em", weight: 700 },
  h2: { size: "1.75rem", lineHeight: 1.2, tracking: "-0.01em", weight: 700 },
  h3: { size: "1.375rem", lineHeight: 1.3, tracking: "-0.01em", weight: 600 },
  h4: { size: "1.125rem", lineHeight: 1.4, tracking: "0", weight: 600 },
  body: { size: "1rem", lineHeight: 1.6, tracking: "0", weight: 400 },
  small: { size: "0.875rem", lineHeight: 1.5, tracking: "0", weight: 400 },
  caption: { size: "0.75rem", lineHeight: 1.4, tracking: "0", weight: 500 },
  mono: { size: "0.875rem", lineHeight: 1.5, tracking: "0", weight: 500 },
} as const;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 16,
  lg: 24,
  xl: 32,
  "2xl": 48,
} as const;

export const radius = {
  sm: 6,
  md: 8,
  lg: 12,
  xl: 16,
  full: 9999,
} as const;

export const elevation = {
  0: "none",
  1: "0 1px 3px rgba(0,0,0,0.04)",
  2: "0 4px 12px rgba(0,0,0,0.08)",
  3: "0 20px 40px rgba(0,0,0,0.12)",
} as const;

export const motion = {
  micro: 100,
  fast: 150,
  base: 200,
  slow: 300,
  easing: "cubic-bezier(0.4, 0, 0.2, 1)",
} as const;

export const chart = {
  navy: navy[500],
  navyLight: navy[300],
  red: red[500],
  gray: gray[300],
  success: semantic.success.DEFAULT,
  warning: semantic.warning.DEFAULT,
} as const;

export type NavyShade = keyof typeof navy;
export type RedShade = keyof typeof red;
export type GrayShade = keyof typeof gray;
