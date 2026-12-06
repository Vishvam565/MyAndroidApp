import { WEEKDAY_LABELS } from '@/constants';
import type {
  AcademicHoliday,
  AttendanceRecord,
  DayOfWeek,
  ISODateString,
  Subject,
  TimetableException,
  TimetableSlot,
} from '@/types';

import { formatDisplayDate, getCurrentDayOfWeek, getTodayISODate } from './date';
import { parseTimeToMinutes } from './timetableValidation';

export type DailyClassStatus = 'current' | 'upcoming' | 'completed' | 'cancelled';

export interface DailyClassItem {
  kind: 'class';
  id: string;
  slotId?: string;
  subjectId: string;
  subjectName: string;
  subjectCode: string;
  accentColor: string;
  startTime: string;
  endTime: string;
  room?: string;
  faculty?: string;
  division?: string;
  batch?: string;
  slotType: 'lecture' | 'lab' | 'tutorial';
  isPractical: boolean;
  status: DailyClassStatus;
  minutesRemaining?: number;
  minutesUntilStart?: number;
  exceptionType?: 'cancelled' | 'rescheduled' | 'extra';
  exceptionId?: string;
  exceptionReason?: string;
}

export interface DailyFreePeriodItem {
  kind: 'free';
  id: string;
  startTime: string;
  endTime: string;
  durationMinutes: number;
  status: 'current' | 'upcoming' | 'completed';
}

export type DailyTimelineItem = DailyClassItem | DailyFreePeriodItem;

export interface DailyScheduleSummary {
  dateISO: ISODateString;
  dayOfWeek: DayOfWeek;
  dayLabel: string;
  displayDate: string;
  isToday: boolean;
  holiday: AcademicHoliday | null;
  items: DailyTimelineItem[];
  classes: DailyClassItem[];
  currentClass: DailyClassItem | null;
  upcomingClasses: DailyClassItem[];
  completedClasses: DailyClassItem[];
  practicalSessions: DailyClassItem[];
  cancelledClasses: DailyClassItem[];
  freePeriods: DailyFreePeriodItem[];
  noClassReason: 'holiday' | 'no-slots' | 'all-cancelled' | null;
}

export interface ScheduleFilterOptions {
  division?: string;
  batch?: string;
}

function norm(value: string | undefined): string {
  return (value ?? '').trim().toUpperCase();
}

export function slotMatchesCohortFilter(
  slot: Pick<TimetableSlot, 'division' | 'batch'>,
  filters: ScheduleFilterOptions,
): boolean {
  const filterDiv = norm(filters.division);
  const filterBatch = norm(filters.batch);

  if (filterDiv && filterDiv !== 'ALL') {
    const slotDiv = norm(slot.division);
    if (slotDiv && slotDiv !== filterDiv) {
      return false;
    }
  }

  if (filterBatch && filterBatch !== 'ALL') {
    const slotBatch = norm(slot.batch);
    if (slotBatch && slotBatch !== filterBatch) {
      return false;
    }
  }

  return true;
}

export function extractScheduleFilterOptions(slots: readonly TimetableSlot[]): {
  divisions: string[];
  batches: string[];
} {
  const divisions = new Set<string>();
  const batches = new Set<string>();

  for (const slot of slots) {
    if (slot.division?.trim()) divisions.add(slot.division.trim().toUpperCase());
    if (slot.batch?.trim()) batches.add(slot.batch.trim().toUpperCase());
  }

  return {
    divisions: Array.from(divisions).sort(),
    batches: Array.from(batches).sort(),
  };
}

export function formatDurationMinutes(totalMinutes: number): string {
  const safe = Math.max(0, Math.round(totalMinutes));
  const hours = Math.floor(safe / 60);
  const mins = safe % 60;
  if (hours === 0) return `${mins}m`;
  if (mins === 0) return `${hours}h`;
  return `${hours}h ${mins}m`;
}

export function shiftISODate(dateISO: ISODateString, deltaDays: number): ISODateString {
  const [yStr, mStr, dStr] = dateISO.split('-');
  const d = new Date(Number(yStr), Number(mStr) - 1, Number(dStr));
  d.setDate(d.getDate() + deltaDays);
  return getTodayISODate(d);
}

export function parseISODateLocal(dateISO: ISODateString): Date {
  const [yStr, mStr, dStr] = dateISO.split('-');
  return new Date(Number(yStr), Number(mStr) - 1, Number(dStr));
}

function classifyPeriodStatus(
  startMin: number,
  endMin: number,
  dateComparison: -1 | 0 | 1,
  nowMinutes: number,
): 'current' | 'upcoming' | 'completed' {
  if (dateComparison < 0) return 'completed';
  if (dateComparison > 0) return 'upcoming';
  if (nowMinutes >= startMin && nowMinutes < endMin) return 'current';
  if (nowMinutes < startMin) return 'upcoming';
  return 'completed';
}

export function buildDailySchedule(params: {
  targetDate?: Date;
  todayDate?: Date;
  nowMinutes?: number;
  slots: readonly TimetableSlot[];
  subjects: readonly Subject[];
  holidays?: readonly AcademicHoliday[];
  exceptions?: readonly TimetableException[];
  attendanceRecords?: readonly AttendanceRecord[];
  filters?: ScheduleFilterOptions;
}): DailyScheduleSummary {
  const targetDate = params.targetDate ?? new Date();
  const todayDate = params.todayDate ?? new Date();
  const dateISO = getTodayISODate(targetDate);
  const todayISO = getTodayISODate(todayDate);
  const dayOfWeek = getCurrentDayOfWeek(targetDate);
  const dayLabel = WEEKDAY_LABELS[dayOfWeek];
  const displayDate = formatDisplayDate(targetDate);
  const isToday = dateISO === todayISO;
  const dateComparison: -1 | 0 | 1 = dateISO < todayISO ? -1 : dateISO > todayISO ? 1 : 0;
  const nowMinutes = params.nowMinutes ?? todayDate.getHours() * 60 + todayDate.getMinutes();

  const subjectMap = new Map(params.subjects.map((sub) => [sub.id, sub]));
  const holiday = (params.holidays ?? []).find((h) => h.date === dateISO) ?? null;

  if (holiday) {
    return {
      dateISO,
      dayOfWeek,
      dayLabel,
      displayDate,
      isToday,
      holiday,
      items: [],
      classes: [],
      currentClass: null,
      upcomingClasses: [],
      completedClasses: [],
      practicalSessions: [],
      cancelledClasses: [],
      freePeriods: [],
      noClassReason: 'holiday',
    };
  }

  const dayExceptions = (params.exceptions ?? []).filter((ex) => ex.date === dateISO);
  const exceptionBySlotId = new Map<string, TimetableException>();
  const extraExceptions: TimetableException[] = [];

  for (const ex of dayExceptions) {
    if (ex.type === 'extra') {
      extraExceptions.push(ex);
    } else if (ex.slotId) {
      exceptionBySlotId.set(ex.slotId, ex);
    }
  }

  const cancelledAttendanceBySlotId = new Set(
    (params.attendanceRecords ?? [])
      .filter((rec) => rec.date === dateISO && rec.status === 'CANCELLED' && rec.slotId)
      .map((rec) => rec.slotId),
  );

  const filters = params.filters ?? {};
  const verifiedTodaySlots = params.slots.filter(
    (slot) =>
      slot.isVerified === true &&
      slot.dayOfWeek === dayOfWeek &&
      slotMatchesCohortFilter(slot, filters),
  );

  const rawClasses: DailyClassItem[] = [];

  for (const slot of verifiedTodaySlots) {
    const exception = exceptionBySlotId.get(slot.id);
    const subject = subjectMap.get(exception?.subjectId ?? slot.subjectId);

    const startTime =
      exception?.type === 'rescheduled' && exception.newStartTime
        ? exception.newStartTime
        : slot.startTime;
    const endTime =
      exception?.type === 'rescheduled' && exception.newEndTime
        ? exception.newEndTime
        : slot.endTime;

    const startMin = parseTimeToMinutes(startTime) ?? 0;
    const endMin = parseTimeToMinutes(endTime) ?? startMin + 60;

    const isCancelled = exception?.type === 'cancelled' || cancelledAttendanceBySlotId.has(slot.id);

    const baseStatus = classifyPeriodStatus(startMin, endMin, dateComparison, nowMinutes);
    const status: DailyClassStatus = isCancelled ? 'cancelled' : baseStatus;
    const slotType = exception?.slotType ?? slot.slotType ?? 'lecture';

    rawClasses.push({
      kind: 'class',
      id: slot.id,
      slotId: slot.id,
      subjectId: subject?.id ?? slot.subjectId,
      subjectName: subject?.name ?? 'Verified Session',
      subjectCode: subject?.code ?? '',
      accentColor: subject?.color ?? '#4f46e5',
      startTime,
      endTime,
      room: exception?.newRoom ?? slot.room,
      faculty: exception?.newFaculty ?? slot.faculty ?? subject?.instructor,
      division: slot.division,
      batch: slot.batch,
      slotType,
      isPractical: slotType === 'lab',
      status,
      minutesRemaining: status === 'current' ? Math.max(0, endMin - nowMinutes) : undefined,
      minutesUntilStart:
        status === 'upcoming' && isToday ? Math.max(0, startMin - nowMinutes) : undefined,
      exceptionType: isCancelled
        ? 'cancelled'
        : exception?.type === 'rescheduled'
          ? 'rescheduled'
          : undefined,
      exceptionId: exception?.id,
      exceptionReason: exception?.reason,
    });
  }

  for (const extra of extraExceptions) {
    if (!slotMatchesCohortFilter({ division: extra.division, batch: extra.batch }, filters)) {
      continue;
    }
    const subject = extra.subjectId ? subjectMap.get(extra.subjectId) : undefined;
    const startTime = extra.newStartTime ?? '09:00';
    const endTime = extra.newEndTime ?? '10:00';
    const startMin = parseTimeToMinutes(startTime) ?? 0;
    const endMin = parseTimeToMinutes(endTime) ?? startMin + 60;
    const status = classifyPeriodStatus(startMin, endMin, dateComparison, nowMinutes);
    const slotType = extra.slotType ?? 'lecture';

    rawClasses.push({
      kind: 'class',
      id: extra.id,
      subjectId: subject?.id ?? extra.subjectId ?? extra.id,
      subjectName: subject?.name ?? extra.reason ?? 'Extra Class',
      subjectCode: subject?.code ?? 'EXTRA',
      accentColor: subject?.color ?? '#2563eb',
      startTime,
      endTime,
      room: extra.newRoom,
      faculty: extra.newFaculty ?? subject?.instructor,
      division: extra.division,
      batch: extra.batch,
      slotType,
      isPractical: slotType === 'lab',
      status,
      minutesRemaining: status === 'current' ? Math.max(0, endMin - nowMinutes) : undefined,
      minutesUntilStart:
        status === 'upcoming' && isToday ? Math.max(0, startMin - nowMinutes) : undefined,
      exceptionType: 'extra',
      exceptionId: extra.id,
      exceptionReason: extra.reason,
    });
  }

  const classes = [...rawClasses].sort((a, b) => a.startTime.localeCompare(b.startTime));

  // Build chronological timeline including free periods (>= 15 min) between active classes
  const items: DailyTimelineItem[] = [];
  const freePeriods: DailyFreePeriodItem[] = [];

  let prevActiveEndMin: number | null = null;
  let prevActiveEndTime: string | null = null;

  for (const cls of classes) {
    const startMin = parseTimeToMinutes(cls.startTime) ?? 0;
    const endMin = parseTimeToMinutes(cls.endTime) ?? startMin;

    if (
      cls.status !== 'cancelled' &&
      prevActiveEndMin !== null &&
      prevActiveEndTime !== null &&
      startMin - prevActiveEndMin >= 15
    ) {
      const freeStatus = classifyPeriodStatus(
        prevActiveEndMin,
        startMin,
        dateComparison,
        nowMinutes,
      );
      const freeItem: DailyFreePeriodItem = {
        kind: 'free',
        id: `free-${prevActiveEndTime}-${cls.startTime}`,
        startTime: prevActiveEndTime,
        endTime: cls.startTime,
        durationMinutes: startMin - prevActiveEndMin,
        status: freeStatus,
      };
      freePeriods.push(freeItem);
      items.push(freeItem);
    }

    items.push(cls);

    if (cls.status !== 'cancelled' && (prevActiveEndMin === null || endMin > prevActiveEndMin)) {
      prevActiveEndMin = endMin;
      prevActiveEndTime = cls.endTime;
    }
  }

  const currentClass = classes.find((c) => c.status === 'current') ?? null;
  const upcomingClasses = classes.filter((c) => c.status === 'upcoming');
  const completedClasses = classes.filter((c) => c.status === 'completed');
  const practicalSessions = classes.filter((c) => c.isPractical && c.status !== 'cancelled');
  const cancelledClasses = classes.filter((c) => c.status === 'cancelled');

  let noClassReason: DailyScheduleSummary['noClassReason'] = null;
  if (classes.length === 0) {
    noClassReason = 'no-slots';
  } else if (cancelledClasses.length === classes.length) {
    noClassReason = 'all-cancelled';
  }

  return {
    dateISO,
    dayOfWeek,
    dayLabel,
    displayDate,
    isToday,
    holiday: null,
    items,
    classes,
    currentClass,
    upcomingClasses,
    completedClasses,
    practicalSessions,
    cancelledClasses,
    freePeriods,
    noClassReason,
  };
}
