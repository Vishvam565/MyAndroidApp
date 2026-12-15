import type { DayOfWeek } from "@/types/domain";

export const APP_NAME = "AttendanceOS";
export const APP_SUBTITLE = "A clear view of classes and attendance.";
export const DEFAULT_ATTENDANCE_TARGET = 75;

export const WEEKDAY_LABELS: Readonly<Record<DayOfWeek, string>> = {
  0: "Sunday",
  1: "Monday",
  2: "Tuesday",
  3: "Wednesday",
  4: "Thursday",
  5: "Friday",
  6: "Saturday",
};

export const WEEKDAY_SHORT: Readonly<Record<DayOfWeek, string>> = {
  0: "Sun",
  1: "Mon",
  2: "Tue",
  3: "Wed",
  4: "Thu",
  5: "Fri",
  6: "Sat",
};

export const ORDERED_WEEKDAYS: readonly DayOfWeek[] = [1, 2, 3, 4, 5, 6, 0];

export const SUBJECT_COLORS = [
  "#285900",
  "#4F8700",
  "#3F7000",
  "#416C24",
  "#708B4C",
  "#234B31",
  "#7E9A53",
  "#4C6F3A",
] as const;

export const SEMESTER_OPTIONS = [
  "Semester 1",
  "Semester 2",
  "Semester 3",
  "Semester 4",
  "Semester 5",
  "Semester 6",
  "Semester 7",
  "Semester 8",
] as const;

export const ACADEMIC_YEAR_OPTIONS = ["2024-2028", "2025-2029", "2026-2030"] as const;
