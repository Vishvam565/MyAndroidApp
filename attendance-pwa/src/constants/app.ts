import type { DayOfWeek } from '@/types';

export const APP_NAME = 'AttendanceOS';
export const APP_TAGLINE = 'Student Attendance & AI Timetable Manager';
export const DEFAULT_ATTENDANCE_TARGET = 75;

export const WEEKDAY_LABELS: Readonly<Record<DayOfWeek, string>> = {
  0: 'Sunday',
  1: 'Monday',
  2: 'Tuesday',
  3: 'Wednesday',
  4: 'Thursday',
  5: 'Friday',
  6: 'Saturday',
};
