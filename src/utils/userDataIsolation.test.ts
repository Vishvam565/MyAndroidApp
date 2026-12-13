import { describe, expect, it } from 'vitest';

import { EMPTY_APP_STATE } from '@/services/localDb';
import {
  reconcileStateSnapshots,
  stripKnownDemoArtifacts,
} from '@/services/syncEngine';
import type {
  AppPersistedState,
  Semester,
  Subject,
  TimetableSlot,
} from '@/types/domain';
import {
  buildEngineSessionsFromSchedule,
  calculateOverallAttendanceReport,
} from '@/utils/attendanceCalculationEngine';
import { parseISODateLocal } from '@/utils/date';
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

describe('user-owned data enforcement & demo/multi-account isolation', () => {
  it('starts a brand new user with completely empty data and zero fabricated stats', () => {
    expect(EMPTY_APP_STATE.profile).toBeNull();
    expect(EMPTY_APP_STATE.semesters).toEqual([]);
    expect(EMPTY_APP_STATE.subjects).toEqual([]);
    expect(EMPTY_APP_STATE.slots).toEqual([]);
    expect(EMPTY_APP_STATE.attendanceRecords).toEqual([]);
    expect(EMPTY_APP_STATE.holidays).toEqual([]);

    const report = calculateOverallAttendanceReport({
      sessions: [],
      subjects: [],
    });
    expect(report.overall.hasEligibleSessions).toBe(false);
    expect(report.overall.presentCount).toBe(0);
    expect(report.overall.absentCount).toBe(0);
    expect(report.subjects).toEqual([]);
  });

  it('shows empty timetable & zero attendance when user only saved academic profile', () => {
    const profileOnly: AppPersistedState = {
      ...EMPTY_APP_STATE,
      profile: {
        id: 'profile-1',
        studentName: 'Vishvam',
        collegeName: 'LDRP',
        department: 'CE',
        semester: 'Semester 5',
        division: 'P',
        batch: 'P1',
        academicYear: '2026-27',
        defaultTargetPercentage: 75,
        onboardingCompleted: true,
        createdAt: '2026-12-13T10:00:00.000Z',
        updatedAt: '2026-12-13T10:00:00.000Z',
      },
      semesters: [SEM_5],
    };

    const schedule = buildDailySchedule({
      targetDate: parseISODateLocal('2026-12-14'),
      todayDate: parseISODateLocal('2026-12-14'),
      slots: profileOnly.slots,
      semesters: profileOnly.semesters,
      subjects: profileOnly.subjects,
    });
    expect(schedule.classes).toEqual([]);
    expect(schedule.noClassReason).toBe('no-slots');
  });

  it('strips known demo/sample artifacts (sem-demo-1, demo-profile) while preserving genuine user timetables & attendance', () => {
    const genuineSubject: Subject = {
      id: 'sub-user-os',
      semesterId: SEM_5.id,
      code: '25CAMJ210',
      name: 'Operating System',
      color: '#285900',
      createdAt: '2026-12-13T06:00:00.000Z',
      updatedAt: '2026-12-13T06:00:00.000Z',
    };
    const genuineSlot: TimetableSlot = {
      id: 'slot-user-mon-1',
      semesterId: SEM_5.id,
      subjectId: genuineSubject.id,
      dayOfWeek: 1,
      startTime: '09:00',
      endTime: '10:00',
      division: 'P',
      slotType: 'lecture',
      isVerified: true,
      createdAt: '2026-12-13T06:00:00.000Z',
      updatedAt: '2026-12-13T06:00:00.000Z',
    };

    const contaminated: AppPersistedState = {
      version: 1,
      profile: {
        id: 'demo-profile',
        studentName: 'Maya Demo',
        collegeName: 'Northstar',
        department: 'CS',
        semester: 'Semester 4',
        division: 'A',
        batch: 'B1',
        academicYear: '2026-27',
        defaultTargetPercentage: 75,
        onboardingCompleted: true,
        createdAt: '2026-12-12T00:00:00.000Z',
        updatedAt: '2026-12-12T00:00:00.000Z',
      },
      semesters: [
        SEM_5,
        {
          id: 'sem-demo-1',
          name: 'Semester 4',
          startDate: '2026-10-01',
          endDate: '2027-03-01',
          isActive: false,
          createdAt: '2026-12-12T00:00:00.000Z',
          updatedAt: '2026-12-12T00:00:00.000Z',
        },
      ],
      subjects: [
        genuineSubject,
        {
          id: 'sub-os',
          semesterId: 'sem-demo-1',
          code: 'CS301',
          name: 'Operating Systems',
          color: '#285900',
          createdAt: '2026-12-12T00:00:00.000Z',
          updatedAt: '2026-12-12T00:00:00.000Z',
        },
      ],
      slots: [
        genuineSlot,
        {
          id: 'slot-mon-1',
          semesterId: 'sem-demo-1',
          subjectId: 'sub-os',
          dayOfWeek: 1,
          startTime: '09:00',
          endTime: '10:00',
          isVerified: true,
          createdAt: '2026-12-12T00:00:00.000Z',
          updatedAt: '2026-12-12T00:00:00.000Z',
        },
      ],
      attendanceRecords: [
        {
          id: '2026-12-07__slot-user-mon-1__25CAMJ210',
          semesterId: SEM_5.id,
          subjectId: genuineSubject.id,
          slotId: genuineSlot.id,
          date: '2026-12-07',
          status: 'PRESENT',
          markedAt: '2026-12-07T09:05:00.000Z',
          updatedAt: '2026-12-07T09:05:00.000Z',
          revision: 1,
        },
        {
          id: '2026-12-07__slot-mon-1',
          semesterId: 'sem-demo-1',
          subjectId: 'sub-os',
          slotId: 'slot-mon-1',
          date: '2026-12-07',
          status: 'ABSENT',
          markedAt: '2026-12-07T09:05:00.000Z',
          updatedAt: '2026-12-07T09:05:00.000Z',
          revision: 1,
        },
      ],
      holidays: [
        {
          id: 'hol-demo',
          semesterId: 'sem-demo-1',
          date: '2026-12-12',
          title: 'Demo Holiday',
          createdAt: '2026-12-12T00:00:00.000Z',
        },
      ],
      exceptions: [],
      settings: EMPTY_APP_STATE.settings,
    };

    const cleaned = stripKnownDemoArtifacts(contaminated);
    expect(cleaned.profile).toBeNull();
    expect(cleaned.semesters.map((s) => s.id)).toEqual([SEM_5.id]);
    expect(cleaned.subjects.map((s) => s.id)).toEqual([genuineSubject.id]);
    expect(cleaned.slots.map((s) => s.id)).toEqual([genuineSlot.id]);
    expect(cleaned.attendanceRecords.map((r) => r.id)).toEqual([
      '2026-12-07__slot-user-mon-1__25CAMJ210',
    ]);
    expect(cleaned.holidays).toEqual([]);

    // Sync reconciliation also blocks demo records from pushing back to cloud
    const reconciled = reconcileStateSnapshots({
      local: cleaned,
      remote: contaminated,
      pendingOutbox: [],
      localDeviceId: 'dev-test',
    });
    expect(reconciled.mergedState.semesters.map((s) => s.id)).toEqual([SEM_5.id]);
    expect(reconciled.dirtyCollections.semesters.some((s) => s.id === 'sem-demo-1')).toBe(false);
  });

  it('keeps Semester 4 and Semester 5 data properly scoped without cross-semester leakage', () => {
    const sem4Slot: TimetableSlot = {
      id: 'slot-sem4',
      semesterId: SEM_4.id,
      subjectId: 'sub-sem4',
      dayOfWeek: 1,
      startTime: '09:00',
      endTime: '10:00',
      isVerified: true,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    };
    const sem5Schedule = buildDailySchedule({
      targetDate: parseISODateLocal('2026-12-14'),
      todayDate: parseISODateLocal('2026-12-14'),
      slots: [sem4Slot],
      semesters: [SEM_4, SEM_5],
      subjects: [],
    });
    expect(sem5Schedule.classes).toHaveLength(0);

    const sessions = buildEngineSessionsFromSchedule({
      attendanceRecords: [],
      slots: [sem4Slot],
      subjects: [],
      semesters: [SEM_4, SEM_5],
      anchorDateISO: '2026-12-14',
      semesterStartDate: SEM_5.startDate,
    });
    expect(sessions).toHaveLength(0);
  });
});
