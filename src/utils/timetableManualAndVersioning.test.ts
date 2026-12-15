import { describe, expect, it } from 'vitest';

import { buildEngineSessionsFromSchedule } from '@/utils/attendanceCalculationEngine';
import {
  normalizeMultiBatchInput,
  slotMatchesCohortFilter,
} from '@/utils/cohortFilters';
import { getScheduledSessionsForHolidayDate } from '@/utils/holidayEngine';
import { buildDailySchedule } from '@/utils/scheduleEngine';
import {
  checkCandidateRecordConflicts,
  validateTimetableRecords,
} from '@/utils/timetableValidation';
import {
  extractAcademicStartYear,
  formatAcademicYearFourYearRange,
  validateStudentProfileInput,
} from '@/utils/profileValidation';
import {
  commitTimetableDraftToState,
  updateSubjectInState,
} from '@/utils/timetableVersioning';
import { DEFAULT_APP_STATE } from '@/services/storage';
import { parseTimetableText } from '@/services/timetableParser';
import type {
  AppPersistedState,
  ParsedTimetableRecord,
  Semester,
} from '@/types/domain';

const TEST_SEMESTER: Semester = {
  id: 'sem-5',
  name: 'Semester 5 • 2026-27',
  startDate: '2026-08-01',
  endDate: '2026-12-31',
  isActive: true,
  createdAt: '2026-08-01T00:00:00.000Z',
  updatedAt: '2026-08-01T00:00:00.000Z',
};

function makeBaseState(): AppPersistedState {
  return {
    ...DEFAULT_APP_STATE,
    profile: {
      id: 'profile',
      studentName: 'Test Student',
      collegeName: '',
      department: 'Computer Engineering',
      semester: 'Semester 5',
      division: 'P',
      batch: 'P1',
      academicYear: '2026-27',
      defaultTargetPercentage: 75,
      onboardingCompleted: true,
      createdAt: '2026-08-01T00:00:00.000Z',
      updatedAt: '2026-08-01T00:00:00.000Z',
    },
    semesters: [TEST_SEMESTER],
  };
}

function makeManualRec(
  partial: Partial<ParsedTimetableRecord> & { id: string },
): ParsedTimetableRecord {
  return {
    rawText: 'Manual entry',
    dayOfWeek: 1,
    startTime: '09:00',
    endTime: '10:00',
    subjectCode: 'CS501',
    subjectName: 'Algorithms',
    room: 'LH-201',
    faculty: null,
    division: 'P',
    batch: null,
    sessionType: 'theory',
    confidence: 100,
    warnings: [],
    needsReview: false,
    source: 'manual',
    ...partial,
  };
}

describe('Manual Timetable Entry, Editing, Multi-Batch, Conflict Detection & Versioning', () => {
  it('supports manual theory, practical, tutorial, and activity classes alongside AI-parsed records', () => {
    const parsed = parseTimetableText(
      'Mon 09:00-10:00 CS301 Operating Systems Room LH-101',
    );
    expect(parsed.records).toHaveLength(1);

    // Edit the AI-extracted card directly (change code, division, batch, type)
    const editedAi: ParsedTimetableRecord = {
      ...parsed.records[0]!,
      subjectCode: 'CS501',
      division: 'P',
      source: 'ai',
    };

    const manualLab = makeManualRec({
      id: 'man-lab',
      dayOfWeek: 1,
      startTime: '10:00',
      endTime: '12:00',
      subjectCode: 'CS502',
      subjectName: 'OS Lab',
      sessionType: 'practical',
      division: 'P',
      batch: 'P1, P2',
    });

    const manualTut = makeManualRec({
      id: 'man-tut',
      dayOfWeek: 1,
      startTime: '13:00',
      endTime: '14:00',
      subjectCode: 'MA501',
      subjectName: 'Discrete Math',
      sessionType: 'tutorial',
      division: 'P',
    });

    const manualActivity = makeManualRec({
      id: 'man-act',
      dayOfWeek: 1,
      startTime: '14:00',
      endTime: '15:00',
      subjectCode: 'ACT01',
      subjectName: 'NSS / Coding Club',
      sessionType: 'activity',
      division: 'P',
    });

    const draft = [editedAi, manualLab, manualTut, manualActivity];
    const validation = validateTimetableRecords(draft);
    expect(validation.canConfirm).toBe(true);
    expect(validation.errorCount).toBe(0);

    const committed = commitTimetableDraftToState(makeBaseState(), draft, {
      mode: 'append',
      nowISO: '2026-09-01T08:00:00.000Z',
    });

    expect(committed.savedSlotCount).toBe(4);
    expect(committed.nextState.slots.map((s) => s.slotType)).toEqual([
      'lecture',
      'lab',
      'tutorial',
      'activity',
    ]);
    expect(committed.nextState.slots[1]?.batch).toBe('P1/P2');

    // Simulate closing and reopening app via JSON roundtrip + inspect Today's Schedule (Monday 2026-09-07)
    const reloaded = JSON.parse(
      JSON.stringify(committed.nextState),
    ) as AppPersistedState;

    const p2Schedule = buildDailySchedule({
      targetDate: new Date('2026-09-07T08:00:00'),
      todayDate: new Date('2026-09-07T08:00:00'),
      slots: reloaded.slots,
      semesters: reloaded.semesters,
      subjects: reloaded.subjects,
      attendanceRecords: reloaded.attendanceRecords,
      filters: { division: 'P', batch: 'P2' },
    });

    // All 4 Monday sessions should appear for Div P, Batch P2 (including P1/P2 lab & activity)
    expect(p2Schedule.classes).toHaveLength(4);
    expect(p2Schedule.classes.map((c) => c.slotType)).toEqual([
      'lecture',
      'lab',
      'tutorial',
      'activity',
    ]);

    // A student in Batch P3 should NOT see the P1/P2 lab, only the 3 shared sessions
    const p3Schedule = buildDailySchedule({
      targetDate: new Date('2026-09-07T08:00:00'),
      todayDate: new Date('2026-09-07T08:00:00'),
      slots: reloaded.slots,
      semesters: reloaded.semesters,
      subjects: reloaded.subjects,
      attendanceRecords: reloaded.attendanceRecords,
      filters: { division: 'P', batch: 'P3' },
    });
    expect(p3Schedule.classes).toHaveLength(3);
    expect(p3Schedule.classes.some((c) => c.slotType === 'lab')).toBe(false);
  });

  it('normalizes multi-batch tokens and matches holiday/schedule filtering across split batches', () => {
    expect(normalizeMultiBatchInput(' 4p1, 4P2 / 4p1 ')).toBe('4P1/4P2');
    expect(
      slotMatchesCohortFilter(
        { division: 'P', batch: '4P1/4P2' },
        { division: 'P', batch: 'P2' },
      ),
    ).toBe(true);
    expect(
      slotMatchesCohortFilter(
        { division: 'P', batch: '4P1/4P2' },
        { division: 'P', batch: 'P3' },
      ),
    ).toBe(false);

    const committed = commitTimetableDraftToState(makeBaseState(), [
      makeManualRec({
        id: 'lab-1',
        dayOfWeek: 1,
        startTime: '11:00',
        endTime: '13:00',
        subjectCode: 'CS505',
        subjectName: 'DBMS Lab',
        sessionType: 'practical',
        division: 'P',
        batch: '4P1/4P2',
      }),
    ]);

    const holidaySessions = getScheduledSessionsForHolidayDate({
      dateISO: '2026-09-07',
      slots: committed.nextState.slots,
      semesters: committed.nextState.semesters,
      subjects: committed.nextState.subjects,
      division: 'P',
      batch: 'P2',
    });
    expect(holidaySessions).toHaveLength(1);
    expect(holidaySessions[0]?.isPractical).toBe(true);
  });

  it('detects duplicates and same-group overlaps while allowing simultaneous labs for different batches', () => {
    const labP1 = makeManualRec({
      id: 'lab-p1',
      dayOfWeek: 2,
      startTime: '11:00',
      endTime: '13:00',
      subjectCode: 'CS502',
      subjectName: 'OS Lab',
      sessionType: 'practical',
      division: 'P',
      batch: 'P1',
    });
    const labP2 = makeManualRec({
      id: 'lab-p2',
      dayOfWeek: 2,
      startTime: '11:00',
      endTime: '13:00',
      subjectCode: 'CS503',
      subjectName: 'CN Lab',
      sessionType: 'practical',
      division: 'P',
      batch: 'P2',
    });

    // Different batches simultaneously on Tue 11:00-13:00 MUST be allowed
    const diffBatchReport = validateTimetableRecords([labP1, labP2]);
    expect(diffBatchReport.canConfirm).toBe(true);
    expect(diffBatchReport.overlapPairCount).toBe(0);

    // Multi-batch lab containing P2 overlapping labP2 MUST be caught
    const overlapCheck = checkCandidateRecordConflicts(
      makeManualRec({
        id: 'lab-p2-p3',
        dayOfWeek: 2,
        startTime: '11:30',
        endTime: '12:30',
        subjectCode: 'CS504',
        subjectName: 'AI Lab',
        sessionType: 'practical',
        division: 'P',
        batch: 'P2, P3',
      }),
      [labP1, labP2],
    );
    expect(overlapCheck.hasConflict).toBe(true);
    expect(overlapCheck.overlaps).toHaveLength(1);

    // Duplicate check catches identical class even with reversed batch list order
    const dupCheck = checkCandidateRecordConflicts(
      makeManualRec({
        id: 'dup-multi',
        dayOfWeek: 2,
        startTime: '11:00',
        endTime: '13:00',
        subjectCode: 'CS502',
        subjectName: 'OS Lab',
        sessionType: 'practical',
        division: 'P',
        batch: 'P2, P1',
      }),
      [
        {
          ...labP1,
          id: 'orig-multi',
          batch: 'P1/P2',
        },
      ],
    );
    expect(dupCheck.hasConflict).toBe(true);
    expect(dupCheck.duplicates).toHaveLength(1);
  });

  it('creates a new timetable version with effectiveDate without overwriting historical attendance or past schedules', () => {
    // Version 1 saved at start of semester
    const v1State = commitTimetableDraftToState(
      makeBaseState(),
      [
        makeManualRec({
          id: 'v1-mon',
          dayOfWeek: 1,
          startTime: '09:00',
          endTime: '10:00',
          subjectCode: 'CS501',
          subjectName: 'Algorithms',
          sessionType: 'theory',
          division: 'P',
        }),
      ],
      { mode: 'append', nowISO: '2026-08-05T08:00:00.000Z' },
    ).nextState;

    // Historical attendance recorded on Mon 2026-09-07 against Version 1
    const v1Slot = v1State.slots[0]!;
    const withAttendance: AppPersistedState = {
      ...v1State,
      attendanceRecords: [
        {
          id: '2026-09-07__' + v1Slot.id,
          semesterId: TEST_SEMESTER.id,
          subjectId: v1Slot.subjectId,
          slotId: v1Slot.id,
          date: '2026-09-07',
          status: 'PRESENT',
          slotType: 'lecture',
          startTime: '09:00',
          endTime: '10:00',
          subjectCode: 'CS501',
          subjectName: 'Algorithms',
          markedAt: '2026-09-07T09:10:00.000Z',
          createdAt: '2026-09-07T09:10:00.000Z',
          updatedAt: '2026-09-07T09:10:00.000Z',
          revision: 1,
          baseRevision: 0,
        },
      ],
    };

    // Revised timetable (Version 2) effective from Mon 2026-09-14 replaces Monday morning with CS599 + Activity
    const v2Result = commitTimetableDraftToState(
      withAttendance,
      [
        makeManualRec({
          id: 'v2-mon-1',
          dayOfWeek: 1,
          startTime: '09:00',
          endTime: '10:00',
          subjectCode: 'CS599',
          subjectName: 'Compiler Design',
          sessionType: 'theory',
          division: 'P',
        }),
        makeManualRec({
          id: 'v2-mon-2',
          dayOfWeek: 1,
          startTime: '10:00',
          endTime: '11:00',
          subjectCode: 'ACT5',
          subjectName: 'Seminar Activity',
          sessionType: 'activity',
          division: 'P',
        }),
      ],
      {
        mode: 'revision',
        effectiveDate: '2026-09-14',
        nowISO: '2026-09-13T10:00:00.000Z',
      },
    );

    expect(v2Result.versionNumber).toBe(2);
    expect(v2Result.nextState.attendanceRecords).toHaveLength(1);
    expect(v2Result.nextState.attendanceRecords[0]?.status).toBe('PRESENT');

    // Old slot closed cleanly at day before effective date (2026-09-13)
    const preservedV1Slot = v2Result.nextState.slots.find(
      (s) => s.id === v1Slot.id,
    );
    expect(preservedV1Slot?.effectiveTo).toBe('2026-09-13');

    // New v2 slots begin on 2026-09-14
    const newV2Slots = v2Result.nextState.slots.filter(
      (s) => (s.timetableVersion ?? 1) === 2,
    );
    expect(newV2Slots).toHaveLength(2);
    expect(newV2Slots.every((s) => s.effectiveFrom === '2026-09-14')).toBe(
      true,
    );

    // Date BEFORE effectiveDate (Mon 2026-09-07) still sees v1 only
    const beforeSchedule = buildDailySchedule({
      targetDate: new Date('2026-09-07T08:00:00'),
      todayDate: new Date('2026-09-07T08:00:00'),
      slots: v2Result.nextState.slots,
      semesters: v2Result.nextState.semesters,
      subjects: v2Result.nextState.subjects,
      attendanceRecords: v2Result.nextState.attendanceRecords,
      filters: { division: 'P', batch: 'P1' },
    });
    expect(beforeSchedule.classes.map((c) => c.subjectCode)).toEqual(['CS501']);

    // Date ON/AFTER effectiveDate (Mon 2026-09-14) sees v2 only
    const afterSchedule = buildDailySchedule({
      targetDate: new Date('2026-09-14T08:00:00'),
      todayDate: new Date('2026-09-14T08:00:00'),
      slots: v2Result.nextState.slots,
      semesters: v2Result.nextState.semesters,
      subjects: v2Result.nextState.subjects,
      attendanceRecords: v2Result.nextState.attendanceRecords,
      filters: { division: 'P', batch: 'P1' },
    });
    expect(afterSchedule.classes.map((c) => c.subjectCode)).toEqual([
      'CS599',
      'ACT5',
    ]);

    // Attendance engine preserves pre-revision record AND only generates v2 pending/missed classes on >= 2026-09-14
    const engineSessions = buildEngineSessionsFromSchedule({
      anchorDateISO: '2026-09-14',
      lookbackDays: 7,
      semesterStartDate: '2026-09-07',
      slots: v2Result.nextState.slots,
      semesters: v2Result.nextState.semesters,
      subjects: v2Result.nextState.subjects,
      attendanceRecords: v2Result.nextState.attendanceRecords,
      filters: { division: 'P', batch: 'P1' },
    });
    const sep7 = engineSessions.filter((s) => s.date === '2026-09-07');
    const sep14 = engineSessions.filter((s) => s.date === '2026-09-14');
    expect(sep7.map((s) => s.subjectCode)).toEqual(['CS501']);
    expect(sep7[0]?.status).toBe('PRESENT');
    expect(sep14.map((s) => s.subjectCode)).toEqual(['CS599', 'ACT5']);
  });

  it('updates subject code and name across semester subjects and historical attendance records while blocking duplicate codes', () => {
    const initial = commitTimetableDraftToState(makeBaseState(), [
      makeManualRec({
        id: 's-1',
        dayOfWeek: 1,
        startTime: '09:00',
        endTime: '10:00',
        subjectCode: 'CS501',
        subjectName: 'Algorithms',
      }),
      makeManualRec({
        id: 's-2',
        dayOfWeek: 2,
        startTime: '09:00',
        endTime: '10:00',
        subjectCode: 'CS502',
        subjectName: 'Databases',
      }),
    ]).nextState;

    const firstSub = initial.subjects[0]!;
    const firstSlot = initial.slots[0]!;
    const withAtt: AppPersistedState = {
      ...initial,
      attendanceRecords: [
        {
          id: '2026-09-07__' + firstSlot.id,
          semesterId: TEST_SEMESTER.id,
          subjectId: firstSub.id,
          slotId: firstSlot.id,
          date: '2026-09-07',
          status: 'PRESENT',
          slotType: 'lecture',
          startTime: '09:00',
          endTime: '10:00',
          subjectCode: firstSub.code,
          subjectName: firstSub.name,
          markedAt: '2026-09-07T09:10:00.000Z',
          createdAt: '2026-09-07T09:10:00.000Z',
          updatedAt: '2026-09-07T09:10:00.000Z',
          revision: 1,
          baseRevision: 0,
        },
      ],
    };

    const dupFail = updateSubjectInState(withAtt, {
      subjectId: firstSub.id,
      code: 'cs502',
      name: 'Algorithms',
    });
    expect(dupFail.ok).toBe(false);
    expect(dupFail.error).toContain('CS502');

    const emptyFail = updateSubjectInState(withAtt, {
      subjectId: firstSub.id,
      code: '   ',
      name: '   ',
    });
    expect(emptyFail.ok).toBe(false);

    const updated = updateSubjectInState(withAtt, {
      subjectId: firstSub.id,
      code: 'cs511',
      name: 'Design & Analysis of Algorithms',
      instructor: 'Prof. Sharma',
      nowISO: '2026-09-10T10:00:00.000Z',
    });

    expect(updated.ok).toBe(true);
    const updatedSub = updated.nextState.subjects.find(
      (s) => s.id === firstSub.id,
    );
    expect(updatedSub?.code).toBe('CS511');
    expect(updatedSub?.name).toBe('Design & Analysis of Algorithms');
    expect(updatedSub?.instructor).toBe('Prof. Sharma');

    const updatedAtt = updated.nextState.attendanceRecords[0];
    expect(updatedAtt?.subjectCode).toBe('CS511');
    expect(updatedAtt?.subjectName).toBe('Design & Analysis of Algorithms');
    expect(updatedAtt?.revision).toBe(2);
  });

  it('auto-computes a 4-year academic year span from a start year (e.g. 2025 -> 2025-2029)', () => {
    expect(formatAcademicYearFourYearRange('2025')).toBe('2025-2029');
    expect(extractAcademicStartYear('2025-2029')).toBe('2025');
    expect(extractAcademicStartYear('2026-27')).toBe('2026');

    const res4Year = validateStudentProfileInput({
      collegeName: 'Test Engineering College',
      department: 'Computer Engineering',
      semester: 'Semester 5',
      division: 'P',
      batch: 'P1',
      academicYear: '2025',
    });
    expect(res4Year.isValid).toBe(true);
    expect(res4Year.normalized.academicYear).toBe('2025-2029');

    const resLegacy = validateStudentProfileInput({
      collegeName: 'Test Engineering College',
      department: 'Computer Engineering',
      semester: 'Semester 5',
      division: 'P',
      batch: 'P1',
      academicYear: '2026-27',
    });
    expect(resLegacy.isValid).toBe(true);

    const resBadSpan = validateStudentProfileInput({
      collegeName: 'Test Engineering College',
      department: 'Computer Engineering',
      semester: 'Semester 5',
      division: 'P',
      batch: 'P1',
      academicYear: '2025-2027',
    });
    expect(resBadSpan.isValid).toBe(false);
    expect(resBadSpan.errors.academicYear).toContain('2025-2029');
  });
});
