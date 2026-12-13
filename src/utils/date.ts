import type { DayOfWeek, ISODateString } from '@/types/domain';

export function getTodayISODate(now: Date = new Date()): ISODateString {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getCurrentDayOfWeek(now: Date = new Date()): DayOfWeek {
  return now.getDay() as DayOfWeek;
}

export function parseISODateLocal(dateISO: ISODateString): Date {
  const [yStr, mStr, dStr] = dateISO.split('-');
  return new Date(Number(yStr), Number(mStr) - 1, Number(dStr));
}

export function shiftISODate(dateISO: ISODateString, deltaDays: number): ISODateString {
  const d = parseISODateLocal(dateISO);
  d.setDate(d.getDate() + deltaDays);
  return getTodayISODate(d);
}

export function formatDisplayDate(now: Date = new Date()): string {
  return now.toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
}

export function formatDurationMinutes(totalMinutes: number): string {
  const safe = Math.max(0, Math.round(totalMinutes));
  const hours = Math.floor(safe / 60);
  const mins = safe % 60;
  if (hours === 0) return `${mins}m`;
  if (mins === 0) return `${hours}h`;
  return `${hours}h ${mins}m`;
}
