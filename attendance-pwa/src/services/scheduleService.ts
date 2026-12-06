import { db, ensureDatabaseInitialized } from '@/database';
import type {
  AcademicHoliday,
  DayOfWeek,
  ISODateString,
  Time24HourString,
  TimetableException,
  TimetableSlot,
} from '@/types';
import { validateTimeRange } from '@/utils';

function makeId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export async function markDateAsHoliday(params: {
  semesterId: string;
  date: ISODateString;
  title: string;
}): Promise<AcademicHoliday> {
  const cleanTitle = params.title.trim();
  if (!cleanTitle) {
    throw new Error('Enter a holiday title (e.g., Public Holiday).');
  }

  await ensureDatabaseInitialized();

  const existing = await db.holidays
    .where('semesterId')
    .equals(params.semesterId)
    .and((h) => h.date === params.date)
    .first();

  const holiday: AcademicHoliday = {
    id: existing?.id ?? makeId('holiday'),
    semesterId: params.semesterId,
    date: params.date,
    title: cleanTitle,
    createdAt: existing?.createdAt ?? new Date().toISOString(),
  };

  await db.holidays.put(holiday);
  return holiday;
}

export async function removeHoliday(holidayId: string): Promise<void> {
  await ensureDatabaseInitialized();
  await db.holidays.delete(holidayId);
}

export async function cancelSlotForDate(params: {
  semesterId: string;
  date: ISODateString;
  slotId: string;
  reason?: string;
}): Promise<TimetableException> {
  await ensureDatabaseInitialized();
  const now = new Date().toISOString();

  const existing = await db.timetableExceptions
    .where('[semesterId+date]')
    .equals([params.semesterId, params.date])
    .and((ex) => ex.slotId === params.slotId)
    .first();

  const exception: TimetableException = {
    id: existing?.id ?? makeId('exc'),
    semesterId: params.semesterId,
    date: params.date,
    slotId: params.slotId,
    type: 'cancelled',
    reason: params.reason?.trim() || 'Cancelled by student',
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };

  await db.timetableExceptions.put(exception);
  return exception;
}

export async function rescheduleSlotForDate(params: {
  semesterId: string;
  date: ISODateString;
  slotId: string;
  newStartTime: Time24HourString;
  newEndTime: Time24HourString;
  newRoom?: string;
  reason?: string;
}): Promise<TimetableException> {
  const timeCheck = validateTimeRange(params.newStartTime, params.newEndTime);
  if (!timeCheck.isValid) {
    throw new Error(timeCheck.error ?? 'Invalid start or end time.');
  }

  await ensureDatabaseInitialized();
  const now = new Date().toISOString();

  const existing = await db.timetableExceptions
    .where('[semesterId+date]')
    .equals([params.semesterId, params.date])
    .and((ex) => ex.slotId === params.slotId)
    .first();

  const exception: TimetableException = {
    id: existing?.id ?? makeId('exc'),
    semesterId: params.semesterId,
    date: params.date,
    slotId: params.slotId,
    type: 'rescheduled',
    newStartTime: params.newStartTime.trim(),
    newEndTime: params.newEndTime.trim(),
    newRoom: params.newRoom?.trim() || undefined,
    reason: params.reason?.trim() || 'Rescheduled for this date',
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };

  await db.timetableExceptions.put(exception);
  return exception;
}

export async function addExtraClassForDate(params: {
  semesterId: string;
  date: ISODateString;
  subjectId?: string;
  startTime: Time24HourString;
  endTime: Time24HourString;
  slotType: 'lecture' | 'lab' | 'tutorial';
  room?: string;
  faculty?: string;
  division?: string;
  batch?: string;
  reason?: string;
}): Promise<TimetableException> {
  const timeCheck = validateTimeRange(params.startTime, params.endTime);
  if (!timeCheck.isValid) {
    throw new Error(timeCheck.error ?? 'Invalid start or end time.');
  }

  await ensureDatabaseInitialized();
  const now = new Date().toISOString();

  const exception: TimetableException = {
    id: makeId('extra'),
    semesterId: params.semesterId,
    date: params.date,
    subjectId: params.subjectId,
    type: 'extra',
    newStartTime: params.startTime.trim(),
    newEndTime: params.endTime.trim(),
    slotType: params.slotType,
    newRoom: params.room?.trim() || undefined,
    newFaculty: params.faculty?.trim() || undefined,
    division: params.division?.trim().toUpperCase() || undefined,
    batch: params.batch?.trim().toUpperCase() || undefined,
    reason: params.reason?.trim() || 'Extra Session',
    createdAt: now,
    updatedAt: now,
  };

  await db.timetableExceptions.put(exception);
  return exception;
}

export async function removeTimetableException(exceptionId: string): Promise<void> {
  await ensureDatabaseInitialized();
  await db.timetableExceptions.delete(exceptionId);
}

export async function updateVerifiedTimetableSlot(
  slotId: string,
  patch: Partial<
    Pick<
      TimetableSlot,
      'dayOfWeek' | 'startTime' | 'endTime' | 'room' | 'faculty' | 'division' | 'batch' | 'slotType'
    >
  >,
): Promise<TimetableSlot> {
  await ensureDatabaseInitialized();

  const existing = await db.timetableSlots.get(slotId);
  if (!existing || existing.isVerified !== true) {
    throw new Error('Verified timetable slot not found.');
  }

  const nextStart = patch.startTime ?? existing.startTime;
  const nextEnd = patch.endTime ?? existing.endTime;
  const timeCheck = validateTimeRange(nextStart, nextEnd);
  if (!timeCheck.isValid) {
    throw new Error(timeCheck.error ?? 'Invalid start or end time.');
  }

  const updated: TimetableSlot = {
    ...existing,
    dayOfWeek: (patch.dayOfWeek ?? existing.dayOfWeek) as DayOfWeek,
    startTime: nextStart.trim(),
    endTime: nextEnd.trim(),
    room: patch.room !== undefined ? patch.room.trim() || undefined : existing.room,
    faculty: patch.faculty !== undefined ? patch.faculty.trim() || undefined : existing.faculty,
    division:
      patch.division !== undefined
        ? patch.division.trim().toUpperCase() || undefined
        : existing.division,
    batch:
      patch.batch !== undefined ? patch.batch.trim().toUpperCase() || undefined : existing.batch,
    slotType: patch.slotType ?? existing.slotType,
    updatedAt: new Date().toISOString(),
  };

  await db.timetableSlots.put(updated);
  return updated;
}

export async function deleteVerifiedTimetableSlot(slotId: string): Promise<void> {
  await ensureDatabaseInitialized();
  await db.timetableSlots.delete(slotId);
}
