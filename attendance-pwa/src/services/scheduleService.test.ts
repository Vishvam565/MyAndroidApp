import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';

import { db } from '@/database';
import type { ParsedTimetableRecord } from '@/types';
import { buildDailySchedule, formatDurationMinutes } from '@/utils';

import {
  addExtraClassForDate,
  cancelSlotForDate,
  markDateAsHoliday,
  removeHoliday,
  removeTimetableException,
  rescheduleSlotForDate,
  updateVerifiedTimetableSlot,
} from './scheduleService';
import { confirmVerifiedTimetable, getActiveTimetable } from './timetableService';

const SAMPLE_VERIFIED_RECORDS: ParsedTimetableRecord[] = [
  {
    id: 'r1',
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
    id: 'r2',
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
  {
    id: 'r3',
    pageNumber: 1,
    dayOfWeek: 1,
    startTime: '13:00',
    endTime: '15:00',
    subjectCode: 'CS301',
    subjectName: 'OS Lab',
    sessionType: 'practical',
    division: 'A',
    batch: 'B1',
    room: 'Systems Lab',
    faculty: 'Dr. Rao',
    rawText: '',
    confidence: 100,
    warnings: [],
    needsReview: false,
  },
  {
    id: 'r4',
    pageNumber: 1,
    dayOfWeek: 1,
    startTime: '13:00',
    endTime: '15:00',
    subjectCode: 'CS302',
    subjectName: 'DBMS Lab',
    sessionType: 'practical',
    division: 'A',
    batch: 'B2',
    room: 'DB Lab',
    faculty: 'Prof. Nair',
    rawText: '',
    confidence: 100,
    warnings: [],
    needsReview: false,
  },
];

describe('Daily & Weekly Schedule Engine + Exceptions & Holidays', () => {
  beforeEach(async () => {
    await db.open();
    await db.semesters.clear();
    await db.subjects.clear();
    await db.timetableSlots.clear();
    await db.holidays.clear();
    await db.timetableExceptions.clear();
    await db.attendanceRecords.clear();
  });

  it('automatically detects weekday, classifies current/upcoming/completed/practical, and computes free periods', async () => {
    const active = await confirmVerifiedTimetable({ records: SAMPLE_VERIFIED_RECORDS });
    const monday = new Date(2026, 11, 7); // Mon, Dec 7, 2026

    const summary = buildDailySchedule({
      targetDate: monday,
      todayDate: monday,
      nowMinutes: 10 * 60 + 30, // 10:30 AM -> CS301 done, CS302 current, OS Lab upcoming
      slots: active.slots,
      subjects: active.subjects,
      filters: { division: 'A', batch: 'B1' },
    });

    expect(summary.dayOfWeek).toBe(1);
    expect(summary.dayLabel).toBe('Monday');
    expect(summary.classes).toHaveLength(3); // B2 lab excluded for B1 student
    expect(summary.completedClasses).toHaveLength(1);
    expect(summary.currentClass?.subjectCode).toBe('CS302');
    expect(summary.currentClass?.minutesRemaining).toBe(45);
    expect(summary.upcomingClasses).toHaveLength(1);
    expect(summary.practicalSessions).toHaveLength(1);

    // Free period between 10:00 and 10:15 (15m) and between 11:15 and 13:00 (105m)
    expect(summary.freePeriods).toHaveLength(2);
    expect(formatDurationMinutes(summary.freePeriods[1]?.durationMinutes ?? 0)).toBe('1h 45m');
  });

  it('handles Sunday no-class message and extra class exceptions', async () => {
    const active = await confirmVerifiedTimetable({ records: SAMPLE_VERIFIED_RECORDS });
    const sunday = new Date(2026, 11, 6); // Sun, Dec 6, 2026

    const emptySunday = buildDailySchedule({
      targetDate: sunday,
      todayDate: sunday,
      slots: active.slots,
      subjects: active.subjects,
    });
    expect(emptySunday.dayOfWeek).toBe(0);
    expect(emptySunday.noClassReason).toBe('no-slots');

    const extra = await addExtraClassForDate({
      semesterId: active.semester!.id,
      date: '2026-12-06',
      subjectId: active.subjects[0]!.id,
      startTime: '11:00',
      endTime: '12:00',
      slotType: 'lecture',
      room: 'LH-105',
      reason: 'Revision Session',
    });

    const exceptions = await db.timetableExceptions.toArray();
    const withExtra = buildDailySchedule({
      targetDate: sunday,
      todayDate: sunday,
      nowMinutes: 9 * 60,
      slots: active.slots,
      subjects: active.subjects,
      exceptions,
    });

    expect(withExtra.noClassReason).toBeNull();
    expect(withExtra.classes).toHaveLength(1);
    expect(withExtra.classes[0]?.exceptionType).toBe('extra');

    await removeTimetableException(extra.id);
    expect(await db.timetableExceptions.count()).toBe(0);
  });

  it('handles cancelled classes, rescheduled classes, and holidays in Dexie', async () => {
    const active = await confirmVerifiedTimetable({ records: SAMPLE_VERIFIED_RECORDS });
    const monday = new Date(2026, 11, 7);
    const slot1 = active.slots.find((s) => s.startTime === '09:00')!;
    const slot2 = active.slots.find((s) => s.startTime === '10:15')!;

    await cancelSlotForDate({
      semesterId: active.semester!.id,
      date: '2026-12-07',
      slotId: slot1.id,
      reason: 'Faculty away',
    });

    await rescheduleSlotForDate({
      semesterId: active.semester!.id,
      date: '2026-12-07',
      slotId: slot2.id,
      newStartTime: '11:30',
      newEndTime: '12:30',
      newRoom: 'LH-305',
    });

    const exceptions = await db.timetableExceptions.toArray();
    const withExceptions = buildDailySchedule({
      targetDate: monday,
      todayDate: monday,
      nowMinutes: 8 * 60,
      slots: active.slots,
      subjects: active.subjects,
      exceptions,
      filters: { division: 'A', batch: 'B1' },
    });

    expect(withExceptions.cancelledClasses).toHaveLength(1);
    const rescheduled = withExceptions.classes.find((c) => c.slotId === slot2.id);
    expect(rescheduled?.startTime).toBe('11:30');
    expect(rescheduled?.room).toBe('LH-305');
    expect(rescheduled?.exceptionType).toBe('rescheduled');

    // Mark date as holiday -> suppresses classes
    const holiday = await markDateAsHoliday({
      semesterId: active.semester!.id,
      date: '2026-12-07',
      title: 'Annual Convocation',
    });

    const holidaySummary = buildDailySchedule({
      targetDate: monday,
      todayDate: monday,
      slots: active.slots,
      subjects: active.subjects,
      holidays: await db.holidays.toArray(),
      exceptions,
    });
    expect(holidaySummary.noClassReason).toBe('holiday');
    expect(holidaySummary.holiday?.title).toBe('Annual Convocation');
    expect(holidaySummary.classes).toHaveLength(0);

    await removeHoliday(holiday.id);
    expect(await db.holidays.count()).toBe(0);
  });

  it('supports updating verified timetable slots directly with time validation', async () => {
    const active = await confirmVerifiedTimetable({ records: SAMPLE_VERIFIED_RECORDS });
    const targetSlot = active.slots[0]!;

    await expect(
      updateVerifiedTimetableSlot(targetSlot.id, {
        startTime: '12:00',
        endTime: '11:00',
      }),
    ).rejects.toThrow();

    await updateVerifiedTimetableSlot(targetSlot.id, {
      startTime: '08:30',
      endTime: '09:30',
      room: 'LH-999',
    });

    const reloaded = await getActiveTimetable();
    const updated = reloaded.slots.find((s) => s.id === targetSlot.id);
    expect(updated?.startTime).toBe('08:30');
    expect(updated?.room).toBe('LH-999');
  });
});
