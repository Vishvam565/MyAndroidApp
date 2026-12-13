import { describe, expect, it } from 'vitest';

import {
  reconcileStateSnapshots,
  type AttendanceWatermarkEntry,
} from '@/services/syncEngine';
import type {
  AppPersistedState,
  AttendanceRecord,
  Semester,
  Subject,
  TimetableSlot,
} from '@/types/domain';
import {
  buildEngineSessionsFromSchedule,
  calculateOverallAttendanceReport,
} from '@/utils/attendanceCalculationEngine';
import { parseISODateLocal } from '@/utils/date';
import {
  applyHolidayToState,
  editHolidayInState,
  getDeterministicHolidayId,
  previewHolidayImpact,
  reconcileExistingHolidaysToState,
  removeHolidayFromState,
  type HolidayAttendanceSnapshot,
} from '@/utils/holidayEngine';
import { buildDailySchedule } from '@/utils/scheduleEngine';

const SEM_4: Semester = {
  id: 'sem-4',
  name: 'Semester 4',
  startDate: '2026-01-01',
  endDate: '2026-06-30',
  isActive: false,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

const SEM_5: Semester = {
  id: 'sem-5',
  name: 'Semester 5',
  startDate: '2026-07-01',
  endDate: '2026-12-31',
  isActive: true,
  createdAt: '2026-07-01T00:00:00.000Z',
  updatedAt: '2026-07-01T00:00:00.000Z',
};

const SUBJECTS: Subject[] = [
  {
    id: 'sub-dm',
    semesterId: 'sem-5',
    code: 'DM',
    name: 'Discrete Mathematics',
    color: '#285900',
    targetPercentage: 75,
    createdAt: '2026-07-01T00:00:00.000Z',
    updatedAt: '2026-07-01T00:00:00.000Z',
  },
  {
    id: 'sub-dsa',
    semesterId: 'sem-5',
    code: 'DSA',
    name: 'DSA',
    color: '#285900',
    targetPercentage: 75,
    createdAt: '2026-07-01T00:00:00.000Z',
    updatedAt: '2026-07-01T00:00:00.000Z',
  },
  {
    id: 'sub-java-lab',
    semesterId: 'sem-5',
    code: 'OOPJ',
    name: 'Java Lab',
    color: '#285900',
    targetPercentage: 75,
    createdAt: '2026-07-01T00:00:00.000Z',
    updatedAt: '2026-07-01T00:00:00.000Z',
  },
  {
    id: 'sub-iks',
    semesterId: 'sem-5',
    code: 'IKS',
    name: 'IKS',
    color: '#285900',
    targetPercentage: 75,
    createdAt: '2026-07-01T00:00:00.000Z',
    updatedAt: '2026-07-01T00:00:00.000Z',
  },
];

// Monday = 2026-12-14 (dayOfWeek = 1)
// Tuesday = 2026-12-15 (dayOfWeek = 2)
// Wednesday = 2026-12-16 (dayOfWeek = 3)
// Sunday = 2026-12-13 (dayOfWeek = 0)
const MONDAY_ISO = '2026-12-14';
const TUESDAY_ISO = '2026-12-15';
const WEDNESDAY_ISO = '2026-12-16';
const SUNDAY_ISO = '2026-12-13';

function makeBaseState(slots: TimetableSlot[], attendanceRecords: AttendanceRecord[] = []): AppPersistedState {
  return {
    version: 1,
    profile: {
      id: 'prof-1',
      studentName: 'Aarav',
      collegeName: 'Demo Engineering College',
      department: 'CS',
      semester: 'Semester 5',
      division: 'A',
      batch: 'B1',
      academicYear: '2026-27',
      defaultTargetPercentage: 75,
      onboardingCompleted: true,
      createdAt: '2026-07-01T00:00:00.000Z',
      updatedAt: '2026-07-01T00:00:00.000Z',
    },
    semesters: [SEM_4, SEM_5],
    subjects: SUBJECTS,
    slots,
    attendanceRecords,
    holidays: [],
    exceptions: [],
    settings: {
      theme: 'light',
      splitTheoryPractical: true,
      lowAttendanceAlerts: true,
    },
  };
}

const MONDAY_SLOTS: TimetableSlot[] = [
  {
    id: 'slot-mon-dm',
    semesterId: 'sem-5',
    subjectId: 'sub-dm',
    dayOfWeek: 1,
    startTime: '09:00',
    endTime: '10:00',
    division: 'A',
    slotType: 'lecture',
    isVerified: true,
    createdAt: '2026-07-01T00:00:00.000Z',
    updatedAt: '2026-07-01T00:00:00.000Z',
  },
  {
    id: 'slot-mon-dsa',
    semesterId: 'sem-5',
    subjectId: 'sub-dsa',
    dayOfWeek: 1,
    startTime: '10:00',
    endTime: '10:50',
    division: 'A',
    slotType: 'lecture',
    isVerified: true,
    createdAt: '2026-07-01T00:00:00.000Z',
    updatedAt: '2026-07-01T00:00:00.000Z',
  },
  {
    id: 'slot-mon-java-b1',
    semesterId: 'sem-5',
    subjectId: 'sub-java-lab',
    dayOfWeek: 1,
    startTime: '11:00',
    endTime: '12:50',
    division: 'A',
    batch: 'B1',
    slotType: 'lab',
    isVerified: true,
    createdAt: '2026-07-01T00:00:00.000Z',
    updatedAt: '2026-07-01T00:00:00.000Z',
  },
  {
    id: 'slot-mon-java-b2',
    semesterId: 'sem-5',
    subjectId: 'sub-java-lab',
    dayOfWeek: 1,
    startTime: '11:00',
    endTime: '12:50',
    division: 'A',
    batch: 'B2',
    slotType: 'lab',
    isVerified: true,
    createdAt: '2026-07-01T00:00:00.000Z',
    updatedAt: '2026-07-01T00:00:00.000Z',
  },
  {
    id: 'slot-mon-iks',
    semesterId: 'sem-5',
    subjectId: 'sub-iks',
    dayOfWeek: 1,
    startTime: '13:20',
    endTime: '14:15',
    division: 'A',
    slotType: 'lecture',
    isVerified: true,
    createdAt: '2026-07-01T00:00:00.000Z',
    updatedAt: '2026-07-01T00:00:00.000Z',
  },
];

describe('holidayEngine automated holiday marking & restoration', () => {
  it('marks all theory and practical/lab sessions on Monday as NO CLASS (CANCELLED) without touching other batches or weekly slots', () => {
    const base = makeBaseState(MONDAY_SLOTS);
    const preview = previewHolidayImpact(base, MONDAY_ISO);
    expect(preview.theoryCount).toBe(3);
    expect(preview.practicalCount).toBe(1);
    expect(preview.scheduledSessions.map((s) => s.slotId)).toEqual([
      'slot-mon-dm',
      'slot-mon-dsa',
      'slot-mon-java-b1',
      'slot-mon-iks',
    ]);

    const applied = applyHolidayToState(base, {
      dateISO: MONDAY_ISO,
      title: 'College Foundation Day',
      watermarks: {},
      snapshots: {},
      nowISO: '2026-12-13T10:00:00.000Z',
    });

    expect(applied.markedCount).toBe(4);
    expect(applied.nextState.slots).toHaveLength(MONDAY_SLOTS.length);
    expect(applied.nextState.holidays).toHaveLength(1);
    expect(applied.nextState.holidays[0]?.id).toBe(
      getDeterministicHolidayId('sem-5', MONDAY_ISO),
    );
    expect(applied.nextState.attendanceRecords).toHaveLength(4);
    expect(
      applied.nextState.attendanceRecords.every((r) => r.status === 'CANCELLED'),
    ).toBe(true);
    // Batch B2 must NOT be marked for B1 student
    expect(
      applied.nextState.attendanceRecords.some((r) => r.slotId === 'slot-mon-java-b2'),
    ).toBe(false);

    // Daily schedule view shows all 4 scheduled classes marked cancelled (NO CLASS)
    const schedule = buildDailySchedule({
      targetDate: parseISODateLocal(MONDAY_ISO),
      todayDate: parseISODateLocal(MONDAY_ISO),
      slots: applied.nextState.slots,
      semesters: applied.nextState.semesters,
      subjects: applied.nextState.subjects,
      holidays: applied.nextState.holidays,
      attendanceRecords: applied.nextState.attendanceRecords,
      filters: { division: 'A', batch: 'B1' },
    });
    expect(schedule.holiday?.title).toBe('College Foundation Day');
    expect(schedule.noClassReason).toBe('holiday');
    expect(schedule.classes).toHaveLength(4);
    expect(schedule.classes.every((c) => c.status === 'cancelled')).toBe(true);
  });

  it('handles day with only theory classes and day with only practical/lab classes', () => {
    const theoryOnlySlot: TimetableSlot = {
      ...MONDAY_SLOTS[0]!,
      id: 'slot-tue-dm',
      dayOfWeek: 2,
    };
    const labOnlySlot: TimetableSlot = {
      ...MONDAY_SLOTS[2]!,
      id: 'slot-wed-lab',
      dayOfWeek: 3,
    };

    const base = makeBaseState([theoryOnlySlot, labOnlySlot]);

    const tueApplied = applyHolidayToState(base, {
      dateISO: TUESDAY_ISO,
      title: 'Theory Off',
      watermarks: {},
      snapshots: {},
    });
    expect(tueApplied.markedCount).toBe(1);
    expect(tueApplied.nextState.attendanceRecords[0]?.slotId).toBe('slot-tue-dm');
    expect(tueApplied.nextState.attendanceRecords[0]?.status).toBe('CANCELLED');

    const wedApplied = applyHolidayToState(tueApplied.nextState, {
      dateISO: WEDNESDAY_ISO,
      title: 'Lab Maintenance Day',
      watermarks: tueApplied.nextWatermarks,
      snapshots: tueApplied.nextSnapshots,
    });
    expect(wedApplied.markedCount).toBe(1);
    expect(
      wedApplied.nextState.attendanceRecords.find((r) => r.slotId === 'slot-wed-lab')?.status,
    ).toBe('CANCELLED');
  });

  it('saves holiday cleanly on a date with zero scheduled classes without creating attendance records', () => {
    const base = makeBaseState(MONDAY_SLOTS);
    const applied = applyHolidayToState(base, {
      dateISO: SUNDAY_ISO,
      title: 'Sunday Break',
      watermarks: {},
      snapshots: {},
    });
    expect(applied.markedCount).toBe(0);
    expect(applied.nextState.holidays).toHaveLength(1);
    expect(applied.nextState.attendanceRecords).toHaveLength(0);
  });

  it('backs up existing Present/Absent attendance before marking holiday, excludes holiday from calculations, and safely restores prior records on cancel', () => {
    const existingRecords: AttendanceRecord[] = [
      {
        id: '2026-12-14__slot-mon-dm__DM',
        semesterId: 'sem-5',
        subjectId: 'sub-dm',
        slotId: 'slot-mon-dm',
        date: MONDAY_ISO,
        status: 'PRESENT',
        slotType: 'lecture',
        startTime: '09:00',
        endTime: '10:00',
        subjectCode: 'DM',
        subjectName: 'Discrete Mathematics',
        markedAt: '2026-12-14T09:05:00.000Z',
        createdAt: '2026-12-14T09:05:00.000Z',
        updatedAt: '2026-12-14T09:05:00.000Z',
        revision: 1,
        baseRevision: 0,
      },
      {
        id: '2026-12-14__slot-mon-java-b1__OOPJ',
        semesterId: 'sem-5',
        subjectId: 'sub-java-lab',
        slotId: 'slot-mon-java-b1',
        date: MONDAY_ISO,
        status: 'ABSENT',
        slotType: 'lab',
        startTime: '11:00',
        endTime: '12:50',
        subjectCode: 'OOPJ',
        subjectName: 'Java Lab',
        markedAt: '2026-12-14T11:05:00.000Z',
        createdAt: '2026-12-14T11:05:00.000Z',
        updatedAt: '2026-12-14T11:05:00.000Z',
        revision: 1,
        baseRevision: 0,
      },
      // Another date must remain untouched
      {
        id: '2026-12-07__slot-mon-dm__DM',
        semesterId: 'sem-5',
        subjectId: 'sub-dm',
        slotId: 'slot-mon-dm',
        date: '2026-12-07',
        status: 'PRESENT',
        slotType: 'lecture',
        markedAt: '2026-12-07T09:05:00.000Z',
        createdAt: '2026-12-07T09:05:00.000Z',
        updatedAt: '2026-12-07T09:05:00.000Z',
        revision: 1,
        baseRevision: 0,
      },
    ];

    const base = makeBaseState(MONDAY_SLOTS, existingRecords);
    const preview = previewHolidayImpact(base, MONDAY_ISO);
    expect(preview.existingMarkedSessions).toHaveLength(2);

    const applied = applyHolidayToState(base, {
      dateISO: MONDAY_ISO,
      title: 'Winter Break',
      watermarks: {},
      snapshots: {},
      nowISO: '2026-12-14T14:00:00.000Z',
    });

    // All 4 Monday sessions are CANCELLED; 2026-12-07 remains PRESENT
    const mondayRecords = applied.nextState.attendanceRecords.filter((r) => r.date === MONDAY_ISO);
    expect(mondayRecords).toHaveLength(4);
    expect(mondayRecords.every((r) => r.status === 'CANCELLED')).toBe(true);
    expect(
      applied.nextState.attendanceRecords.find((r) => r.date === '2026-12-07')?.status,
    ).toBe('PRESENT');

    // Holiday sessions are excluded from attendance calculation percentage
    const sessionsDuringHoliday = buildEngineSessionsFromSchedule({
      attendanceRecords: applied.nextState.attendanceRecords,
      slots: applied.nextState.slots,
      subjects: applied.nextState.subjects,
      holidays: applied.nextState.holidays,
      semesters: applied.nextState.semesters,
      anchorDateISO: MONDAY_ISO,
      lookbackDays: 7,
      filters: { division: 'A', batch: 'B1' },
    });
    const reportDuringHoliday = calculateOverallAttendanceReport({
      sessions: sessionsDuringHoliday,
      subjects: applied.nextState.subjects,
    });
    expect(reportDuringHoliday.overall.presentCount).toBe(1); // only 2026-12-07
    expect(reportDuringHoliday.overall.absentCount).toBe(0);
    expect(reportDuringHoliday.overall.percentage).toBe(100);

    // Cancel holiday -> restores DM=PRESENT, Java Lab=ABSENT, removes DSA & IKS back to NOT_MARKED
    const removed = removeHolidayFromState(applied.nextState, {
      holidayId: applied.holiday.id,
      watermarks: applied.nextWatermarks,
      snapshots: applied.nextSnapshots,
      nowISO: '2026-12-14T15:00:00.000Z',
    });

    expect(removed.nextState.holidays).toHaveLength(0);
    const restoredMonday = removed.nextState.attendanceRecords.filter((r) => r.date === MONDAY_ISO);
    expect(restoredMonday).toHaveLength(2);
    expect(restoredMonday.find((r) => r.slotId === 'slot-mon-dm')?.status).toBe('PRESENT');
    expect(restoredMonday.find((r) => r.slotId === 'slot-mon-java-b1')?.status).toBe('ABSENT');
    expect(restoredMonday.find((r) => r.slotId === 'slot-mon-dm')?.revision).toBe(3);
    expect(removed.nextWatermarks[`${MONDAY_ISO}__slot-mon-dsa`]?.deletedAt).toBeTruthy();
  });

  it('supports editing a holiday title and moving its date safely', () => {
    const base = makeBaseState([
      ...MONDAY_SLOTS,
      { ...MONDAY_SLOTS[0]!, id: 'slot-tue-dm', dayOfWeek: 2 },
    ]);
    let watermarks: Record<string, AttendanceWatermarkEntry> = {};
    let snapshots: Record<string, HolidayAttendanceSnapshot> = {};

    const applied = applyHolidayToState(base, {
      dateISO: MONDAY_ISO,
      title: 'Old Title',
      watermarks,
      snapshots,
    });
    watermarks = applied.nextWatermarks;
    snapshots = applied.nextSnapshots;

    const renamed = editHolidayInState(applied.nextState, {
      holidayId: applied.holiday.id,
      newTitle: 'Updated Holiday Title',
      watermarks,
      snapshots,
    });
    expect(renamed.nextState.holidays[0]?.title).toBe('Updated Holiday Title');
    expect(
      renamed.nextState.attendanceRecords.every((r) => r.notes === 'Holiday: Updated Holiday Title'),
    ).toBe(true);

    const moved = editHolidayInState(renamed.nextState, {
      holidayId: applied.holiday.id,
      newDateISO: TUESDAY_ISO,
      newTitle: 'Moved Holiday',
      watermarks: renamed.nextWatermarks,
      snapshots: renamed.nextSnapshots,
    });
    expect(moved.nextState.holidays).toHaveLength(1);
    expect(moved.nextState.holidays[0]?.date).toBe(TUESDAY_ISO);
    expect(moved.nextState.attendanceRecords.filter((r) => r.date === MONDAY_ISO)).toHaveLength(0);
    expect(moved.nextState.attendanceRecords.filter((r) => r.date === TUESDAY_ISO)).toHaveLength(1);
  });

  it('prevents duplicate holidays during offline sync reconciliation and isolates holidays by semester', () => {
    const base = makeBaseState(MONDAY_SLOTS);
    const applied = applyHolidayToState(base, {
      dateISO: MONDAY_ISO,
      title: 'Local Offline Holiday',
      watermarks: {},
      snapshots: {},
      nowISO: '2026-12-13T11:00:00.000Z',
    });

    const reconciled = reconcileStateSnapshots({
      local: applied.nextState,
      remote: {
        profile: applied.nextState.profile,
        settings: applied.nextState.settings,
        semesters: applied.nextState.semesters,
        subjects: applied.nextState.subjects,
        slots: applied.nextState.slots,
        attendanceRecords: applied.nextState.attendanceRecords,
        holidays: [
          ...applied.nextState.holidays,
          {
            id: 'legacy-duplicate-hol',
            semesterId: 'sem-5',
            date: MONDAY_ISO,
            title: 'Duplicate Remote Holiday',
            createdAt: '2026-12-13T08:00:00.000Z',
            updatedAt: '2026-12-13T08:00:00.000Z',
          },
          {
            id: getDeterministicHolidayId('sem-4', MONDAY_ISO),
            semesterId: 'sem-4',
            date: MONDAY_ISO,
            title: 'Sem 4 Old Holiday',
            createdAt: '2026-02-01T08:00:00.000Z',
            updatedAt: '2026-02-01T08:00:00.000Z',
          },
        ],
        exceptions: [],
      },
      pendingOutbox: [],
      localDeviceId: 'dev-a',
    });

    // Only one holiday kept for sem-5 on MONDAY_ISO (deterministic winner), plus sem-4 kept isolated
    const sem5MondayHolidays = reconciled.mergedState.holidays.filter(
      (h) => h.semesterId === 'sem-5' && h.date === MONDAY_ISO,
    );
    expect(sem5MondayHolidays).toHaveLength(1);
    expect(sem5MondayHolidays[0]?.title).toBe('Local Offline Holiday');

    // A Sem 4 holiday on the same calendar date does not block Sem 5 schedule
    const sem5Schedule = buildDailySchedule({
      targetDate: parseISODateLocal(MONDAY_ISO),
      todayDate: parseISODateLocal(MONDAY_ISO),
      slots: MONDAY_SLOTS,
      semesters: [SEM_4, SEM_5],
      subjects: SUBJECTS,
      holidays: [
        {
          id: getDeterministicHolidayId('sem-4', MONDAY_ISO),
          semesterId: 'sem-4',
          date: MONDAY_ISO,
          title: 'Sem 4 Old Holiday',
          createdAt: '2026-02-01T08:00:00.000Z',
          updatedAt: '2026-02-01T08:00:00.000Z',
        },
      ],
      filters: { division: 'A', batch: 'B1' },
    });
    expect(sem5Schedule.holiday).toBeNull();
    expect(sem5Schedule.classes).toHaveLength(4);
    expect(sem5Schedule.classes.every((c) => c.status !== 'cancelled')).toBe(true);
  });

  it('automatically backfills NO CLASS (CANCELLED) records for pre-existing holidays from earlier versions or remote devices', () => {
    const base = makeBaseState(MONDAY_SLOTS);
    base.holidays = [
      {
        id: 'legacy-hol-mon',
        semesterId: 'sem-5',
        date: MONDAY_ISO,
        title: 'Legacy Holiday',
        createdAt: '2026-12-10T08:00:00.000Z',
        updatedAt: '2026-12-10T08:00:00.000Z',
      },
    ];

    const recon = reconcileExistingHolidaysToState(base, {
      watermarks: {},
      snapshots: {},
      nowISO: '2026-12-13T11:00:00.000Z',
    });

    expect(recon.changed).toBe(true);
    expect(recon.nextState.attendanceRecords).toHaveLength(4);
    expect(
      recon.nextState.attendanceRecords.every((r) => r.status === 'CANCELLED'),
    ).toBe(true);
  });
});
