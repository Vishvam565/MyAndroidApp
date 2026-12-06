import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';

import { db } from '@/database';
import type { ParsedTimetableRecord } from '@/types';
import { buildDailySchedule, summarizeAttendanceRecords } from '@/utils';

import {
  AttendanceConfirmationRequiredError,
  AttendanceValidationError,
  collectPendingAttendanceSessions,
  editAttendance,
  getAttendanceForDate,
  getAttendanceHistory,
  getEffectiveSessionStatus,
  markAttendance,
} from './attendanceService';
import { confirmVerifiedTimetable } from './timetableService';

const VERIFIED_RECORDS: ParsedTimetableRecord[] = [
  {
    id: 'm1',
    pageNumber: 1,
    dayOfWeek: 1,
    startTime: '09:00',
    endTime: '10:00',
    subjectCode: 'CS301',
    subjectName: 'Operating Systems',
    sessionType: 'theory',
    division: 'A',
    batch: null,
    room: 'LH-204',
    faculty: 'Dr. Rao',
    rawText: '',
    confidence: 100,
    warnings: [],
    needsReview: false,
  },
  {
    id: 'm2',
    pageNumber: 1,
    dayOfWeek: 1,
    startTime: '10:15',
    endTime: '11:15',
    subjectCode: 'CS302',
    subjectName: 'DBMS',
    sessionType: 'theory',
    division: 'A',
    batch: null,
    room: 'LH-204',
    faculty: 'Prof. Nair',
    rawText: '',
    confidence: 100,
    warnings: [],
    needsReview: false,
  },
];

describe('Manual Attendance module (creation, editing, duplicate prevention & status rules)', () => {
  beforeEach(async () => {
    await db.open();
    await db.semesters.clear();
    await db.subjects.clear();
    await db.timetableSlots.clear();
    await db.holidays.clear();
    await db.timetableExceptions.clear();
    await db.attendanceRecords.clear();
  });

  it('keeps unmarked sessions as NOT_MARKED (pending) and never auto-marks PRESENT', async () => {
    const active = await confirmVerifiedTimetable({ records: VERIFIED_RECORDS });
    const monday = new Date(2026, 11, 7); // 2026-12-07

    const summary = buildDailySchedule({
      targetDate: monday,
      todayDate: monday,
      slots: active.slots,
      subjects: active.subjects,
    });

    const dayRecords = await getAttendanceForDate(active.semester!.id, '2026-12-07');
    expect(dayRecords).toHaveLength(0);

    for (const session of summary.classes) {
      expect(getEffectiveSessionStatus(session, dayRecords)).toBe('NOT_MARKED');
    }

    const pending = collectPendingAttendanceSessions({
      anchorDateISO: '2026-12-07',
      lookbackDays: 1,
      slots: active.slots,
      subjects: active.subjects,
      holidays: [],
      exceptions: [],
      attendanceRecords: dayRecords,
    });

    expect(pending).toHaveLength(2);
    expect(pending.every((p) => p.currentStatus === 'NOT_MARKED')).toBe(true);
  });

  it('creates attendance in IndexedDB, prevents duplicates, and requires confirmation to edit marked records', async () => {
    const active = await confirmVerifiedTimetable({ records: VERIFIED_RECORDS });
    const slot = active.slots[0]!;

    const created = await markAttendance({
      semesterId: active.semester!.id,
      subjectId: slot.subjectId,
      slotId: slot.id,
      date: '2026-12-07',
      status: 'PRESENT',
      slotType: slot.slotType,
      startTime: slot.startTime,
      endTime: slot.endTime,
      subjectCode: 'CS301',
      subjectName: 'Operating Systems',
    });

    expect(created.status).toBe('PRESENT');
    expect(created.editCount).toBe(0);
    expect(await db.attendanceRecords.count()).toBe(1);

    // Re-marking the exact same status must not create a duplicate record
    const idempotent = await markAttendance({
      semesterId: active.semester!.id,
      subjectId: slot.subjectId,
      slotId: slot.id,
      date: '2026-12-07',
      status: 'PRESENT',
    });
    expect(idempotent.id).toBe(created.id);
    expect(await db.attendanceRecords.count()).toBe(1);

    // Attempting to change an already marked record without confirmation must throw
    await expect(
      markAttendance({
        semesterId: active.semester!.id,
        subjectId: slot.subjectId,
        slotId: slot.id,
        date: '2026-12-07',
        status: 'ABSENT',
      }),
    ).rejects.toThrow(AttendanceConfirmationRequiredError);

    // Confirming edit updates existing record in-place without duplicates
    const edited = await editAttendance({
      semesterId: active.semester!.id,
      subjectId: slot.subjectId,
      slotId: slot.id,
      date: '2026-12-07',
      status: 'ABSENT',
      notes: 'Missed morning bus',
    });

    expect(edited.id).toBe(created.id);
    expect(edited.status).toBe('ABSENT');
    expect(edited.editCount).toBe(1);
    expect(edited.notes).toBe('Missed morning bus');
    expect(await db.attendanceRecords.count()).toBe(1);

    // Reopen DB to verify persistence
    db.close();
    const persistedForDate = await getAttendanceForDate(active.semester!.id, '2026-12-07');
    expect(persistedForDate).toHaveLength(1);
    expect(persistedForDate[0]?.status).toBe('ABSENT');
  });

  it('excludes CANCELLED and NOT_MARKED sessions from present/absent counts', () => {
    const breakdown = summarizeAttendanceRecords(
      [
        { status: 'PRESENT' },
        { status: 'PRESENT' },
        { status: 'ABSENT' },
        { status: 'CANCELLED' },
        { status: 'CANCELLED' },
        { status: 'NOT_MARKED' },
      ],
      75,
    );

    expect(breakdown.presentCount).toBe(2);
    expect(breakdown.absentCount).toBe(1);
    expect(breakdown.cancelledCount).toBe(2);
    expect(breakdown.notMarkedCount).toBe(1);
    expect(breakdown.conducted).toBe(3); // 2 PRESENT + 1 ABSENT; CANCELLED & NOT_MARKED excluded
    expect(breakdown.percentage).toBeCloseTo(66.67, 2);
  });

  it('maintains chronological historical attendance and rejects invalid inputs', async () => {
    const active = await confirmVerifiedTimetable({ records: VERIFIED_RECORDS });
    const slot1 = active.slots[0]!;
    const slot2 = active.slots[1]!;

    await expect(
      markAttendance({
        semesterId: active.semester!.id,
        subjectId: slot1.subjectId,
        slotId: slot1.id,
        date: '12-07-2026',
        status: 'PRESENT',
      }),
    ).rejects.toThrow(AttendanceValidationError);

    await markAttendance({
      semesterId: active.semester!.id,
      subjectId: slot1.subjectId,
      slotId: slot1.id,
      date: '2026-11-30',
      status: 'PRESENT',
      startTime: '09:00',
    });

    await markAttendance({
      semesterId: active.semester!.id,
      subjectId: slot2.subjectId,
      slotId: slot2.id,
      date: '2026-12-07',
      status: 'CANCELLED',
      startTime: '10:15',
    });

    const allHistory = await getAttendanceHistory(active.semester!.id);
    expect(allHistory).toHaveLength(2);
    expect(allHistory[0]?.date).toBe('2026-12-07');
    expect(allHistory[1]?.date).toBe('2026-11-30');

    const cancelledOnly = await getAttendanceHistory(active.semester!.id, {
      status: 'CANCELLED',
    });
    expect(cancelledOnly).toHaveLength(1);
    expect(cancelledOnly[0]?.slotId).toBe(slot2.id);
  });
});
