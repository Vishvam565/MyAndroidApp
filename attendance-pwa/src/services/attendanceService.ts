import { db, ensureDatabaseInitialized } from '@/database';
import type {
  AcademicHoliday,
  AttendanceRecord,
  AttendanceStatus,
  ISODateString,
  Subject,
  Time24HourString,
  TimetableException,
  TimetableSlot,
} from '@/types';
import {
  buildDailySchedule,
  parseISODateLocal,
  shiftISODate,
  type DailyClassItem,
  type ScheduleFilterOptions,
} from '@/utils';

const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export class AttendanceValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AttendanceValidationError';
  }
}

export class AttendanceConfirmationRequiredError extends Error {
  readonly previousStatus: AttendanceStatus;
  readonly nextStatus: AttendanceStatus;

  constructor(previousStatus: AttendanceStatus, nextStatus: AttendanceStatus) {
    super(
      `Attendance is already marked as ${previousStatus}. Confirm before changing to ${nextStatus}.`,
    );
    this.name = 'AttendanceConfirmationRequiredError';
    this.previousStatus = previousStatus;
    this.nextStatus = nextStatus;
  }
}

export interface MarkAttendanceInput {
  semesterId: string;
  subjectId: string;
  slotId: string;
  date: ISODateString;
  status: AttendanceStatus;
  slotType?: 'lecture' | 'lab' | 'tutorial';
  startTime?: Time24HourString;
  endTime?: Time24HourString;
  subjectCode?: string;
  subjectName?: string;
  notes?: string;
  confirmEdit?: boolean;
}

export interface PendingSessionEntry {
  dateISO: ISODateString;
  displayDate: string;
  dayLabel: string;
  session: DailyClassItem;
  currentStatus: AttendanceStatus;
}

export function buildAttendanceRecordId(
  semesterId: string,
  date: ISODateString,
  slotId: string,
): string {
  return `att__${semesterId}__${date}__${slotId}`;
}

function isMarkedStatus(status: AttendanceStatus): boolean {
  return status === 'PRESENT' || status === 'ABSENT' || status === 'CANCELLED';
}

export async function markAttendance(input: MarkAttendanceInput): Promise<AttendanceRecord> {
  if (!input.semesterId.trim() || !input.subjectId.trim() || !input.slotId.trim()) {
    throw new AttendanceValidationError('Semester, subject, and session slot are required.');
  }
  if (!ISO_DATE_REGEX.test(input.date)) {
    throw new AttendanceValidationError('Date must be formatted as YYYY-MM-DD.');
  }

  await ensureDatabaseInitialized();

  const canonicalId = buildAttendanceRecordId(input.semesterId, input.date, input.slotId);

  return db.transaction('rw', db.attendanceRecords, async () => {
    const matchesByIndex = await db.attendanceRecords
      .where('[slotId+date]')
      .equals([input.slotId, input.date])
      .and((rec) => rec.semesterId === input.semesterId)
      .toArray();

    const direct = await db.attendanceRecords.get(canonicalId);
    const existingList = matchesByIndex.length > 0 ? matchesByIndex : direct ? [direct] : [];

    const existing = existingList[0] ?? null;

    if (
      existing &&
      isMarkedStatus(existing.status) &&
      existing.status !== input.status &&
      !input.confirmEdit
    ) {
      throw new AttendanceConfirmationRequiredError(existing.status, input.status);
    }

    if (existing && existing.status === input.status && input.notes === undefined) {
      return existing;
    }

    const now = new Date().toISOString();
    const wasPreviouslyMarked = Boolean(existing && isMarkedStatus(existing.status));

    const record: AttendanceRecord = {
      id: existing?.id ?? canonicalId,
      semesterId: input.semesterId,
      subjectId: input.subjectId,
      slotId: input.slotId,
      date: input.date,
      status: input.status,
      slotType: input.slotType ?? existing?.slotType,
      startTime: input.startTime ?? existing?.startTime,
      endTime: input.endTime ?? existing?.endTime,
      subjectCode: input.subjectCode ?? existing?.subjectCode,
      subjectName: input.subjectName ?? existing?.subjectName,
      notes: input.notes !== undefined ? input.notes.trim() || undefined : existing?.notes,
      markedAt: existing?.markedAt ?? now,
      updatedAt: now,
      editCount: wasPreviouslyMarked ? (existing?.editCount ?? 0) + 1 : (existing?.editCount ?? 0),
    };

    // Remove any unexpected duplicate rows for the same session & date if found
    if (existingList.length > 1) {
      const duplicateIds = existingList.slice(1).map((r) => r.id);
      await db.attendanceRecords.bulkDelete(duplicateIds);
    }

    await db.attendanceRecords.put(record);
    return record;
  });
}

export async function editAttendance(
  input: Omit<MarkAttendanceInput, 'confirmEdit'>,
): Promise<AttendanceRecord> {
  return markAttendance({ ...input, confirmEdit: true });
}

export async function getAttendanceForDate(
  semesterId: string,
  date: ISODateString,
): Promise<AttendanceRecord[]> {
  await ensureDatabaseInitialized();
  return db.attendanceRecords.where('[semesterId+date]').equals([semesterId, date]).toArray();
}

export async function getAttendanceHistory(
  semesterId: string,
  options: { subjectId?: string; status?: AttendanceStatus } = {},
): Promise<AttendanceRecord[]> {
  await ensureDatabaseInitialized();

  const records = await db.attendanceRecords.where('semesterId').equals(semesterId).toArray();

  return records
    .filter((rec) => {
      if (options.subjectId && rec.subjectId !== options.subjectId) {
        return false;
      }
      if (options.status && rec.status !== options.status) {
        return false;
      }
      return true;
    })
    .sort((a, b) => {
      const dateCmp = b.date.localeCompare(a.date);
      if (dateCmp !== 0) return dateCmp;
      return (b.startTime ?? '').localeCompare(a.startTime ?? '');
    });
}

export function getEffectiveSessionStatus(
  session: DailyClassItem,
  recordsForDate: readonly AttendanceRecord[],
): AttendanceStatus {
  const sessionKey = session.slotId ?? session.id;
  const matched = recordsForDate.find((rec) => rec.slotId === sessionKey);
  if (matched) {
    return matched.status;
  }
  if (session.status === 'cancelled') {
    return 'CANCELLED';
  }
  return 'NOT_MARKED';
}

export function collectPendingAttendanceSessions(params: {
  anchorDateISO: ISODateString;
  lookbackDays?: number;
  semesterStartDate?: ISODateString;
  slots: readonly TimetableSlot[];
  subjects: readonly Subject[];
  holidays: readonly AcademicHoliday[];
  exceptions: readonly TimetableException[];
  attendanceRecords: readonly AttendanceRecord[];
  filters?: ScheduleFilterOptions;
}): PendingSessionEntry[] {
  const lookback = params.lookbackDays ?? 6;
  const pending: PendingSessionEntry[] = [];

  for (let offset = 0; offset <= lookback; offset += 1) {
    const dateISO = shiftISODate(params.anchorDateISO, -offset);
    if (params.semesterStartDate && dateISO < params.semesterStartDate) {
      break;
    }

    const summary = buildDailySchedule({
      targetDate: parseISODateLocal(dateISO),
      slots: params.slots,
      subjects: params.subjects,
      holidays: params.holidays,
      exceptions: params.exceptions,
      attendanceRecords: params.attendanceRecords,
      filters: params.filters,
    });

    if (summary.holiday) {
      continue;
    }

    const recordsForDate = params.attendanceRecords.filter((rec) => rec.date === dateISO);

    for (const session of summary.classes) {
      const effectiveStatus = getEffectiveSessionStatus(session, recordsForDate);
      if (effectiveStatus === 'NOT_MARKED') {
        pending.push({
          dateISO,
          displayDate: summary.displayDate,
          dayLabel: summary.dayLabel,
          session,
          currentStatus: 'NOT_MARKED',
        });
      }
    }
  }

  return pending;
}
