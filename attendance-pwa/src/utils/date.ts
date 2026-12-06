import type { DayOfWeek, ISODateString } from '@/types';

export function getTodayISODate(now: Date = new Date()): ISODateString {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getCurrentDayOfWeek(now: Date = new Date()): DayOfWeek {
  return now.getDay() as DayOfWeek;
}

export function formatDisplayDate(now: Date = new Date()): string {
  return now.toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
}
