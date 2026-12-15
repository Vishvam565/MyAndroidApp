import { describe, expect, it } from 'vitest';

import {
  buildAttendanceReport,
  buildAttendanceReportHtml,
  DEFAULT_REPORT_FILTERS,
} from '@/services/attendanceReportPdf';
import type {
  AcademicHoliday,
  AppPersistedState,
  AttendanceRecord,
  Semester,
  Subject,
  TimetableSlot,
} from '@/types/domain';
import {
  buildEngineSessionsFromSchedule,
  calculateOverallAttendanceReport,
  calculateSubjectAttendance,
  computeSemesterLookbackDays,
} from '@/utils/attendanceCalculationEngine';

const STAMP = '2026-12-01T00:00:00.000Z';

const SEM: Semester = {
  id: 'sem-5',
  name: 'Semester 5 · 2026-27',
  startDate: '2026-12-01',
  endDate: '2026-12-31',
  isActive: true,
  createdAt: STAMP,
  updatedAt: STAMP,
};

const SUB_DBMS: Subject = {
  id: 'sub-dbms',
  semesterId: SEM.id,
  code: 'CS501',
  name: 'Database Management Systems',
  color: '#285900',
  targetPercentage: 75,
  createdAt: STAMP,
  updatedAt: STAMP,
};

const SUB_OS: Subject = {
  id: 'sub-os',
  semesterId: SEM.id,
  code: 'CS502',
  name: 'Operating Systems',
  color: '#1967FF',
  targetPercentage: 80,
  createdAt: STAMP,
  updatedAt: STAMP,
};

const SLOTS: TimetableSlot[] = [
  {
    id: 'slot-dbms-th',
    semesterId: SEM.id,
    subjectId: SUB_DBMS.id,
    dayOfWeek: 1, // Monday
    startTime: '09:00',
    endTime: '10:00',
    division: 'P',
    slotType: 'lecture',
    isVerified: true,
    createdAt: STAMP,
    updatedAt: STAMP,
  },
  {
    id: 'slot-dbms-lab-p1',
    semesterId: SEM.id,
    subjectId: SUB_DBMS.id,
    dayOfWeek: 1, // Monday
    startTime: '11:00',
    endTime: '13:00',
    division: 'P',
    batch: 'P1',
    slotType: 'lab',
    isVerified: true,
    createdAt: STAMP,
    updatedAt: STAMP,
  },
  {
    id: 'slot-dbms-lab-p2',
    semesterId: SEM.id,
    subjectId: SUB_DBMS.id,
    dayOfWeek: 1, // Monday
    startTime: '11:00',
    endTime: '13:00',
    division: 'P',
    batch: 'P2',
    slotType: 'lab',
    isVerified: true,
    createdAt: STAMP,
    updatedAt: STAMP,
  },
  {
    id: 'slot-os-tut',
    semesterId: SEM.id,
    subjectId: SUB_OS.id,
    dayOfWeek: 2, // Tuesday
    startTime: '10:00',
    endTime: '11:00',
    division: 'P',
    slotType: 'tutorial',
    isVerified: true,
    createdAt: STAMP,
    updatedAt: STAMP,
  },
];

describe('attendanceCalculationEngine core calculations & optimizations', () => {
  it('computes theory, practical, and overall attendance while excluding CANCELLED and NOT_MARKED', () => {
    const summary = calculateSubjectAttendance(
      [
        { subjectId: SUB_DBMS.id, date: '2026-12-07', status: 'PRESENT', slotType: 'lecture' },
        { subjectId: SUB_DBMS.id, date: '2026-12-08', status: 'ABSENT', slotType: 'lecture' },
        { subjectId: SUB_DBMS.id, date: '2026-12-09', status: 'CANCELLED', slotType: 'lecture' },
        { subjectId: SUB_DBMS.id, date: '2026-12-10', status: 'NOT_MARKED', slotType: 'lecture' },
        { subjectId: SUB_DBMS.id, date: '2026-12-07', status: 'PRESENT', slotType: 'lab' },
        { subjectId: SUB_DBMS.id, date: '2026-12-14', status: 'PRESENT', slotType: 'lab' },
      ],
      SUB_DBMS.id,
      {
        subjectCode: SUB_DBMS.code,
        subjectName: SUB_DBMS.name,
        targetPercentage: SUB_DBMS.targetPercentage,
      },
    );

    expect(summary.theory.presentCount).toBe(1);
    expect(summary.theory.absentCount).toBe(1);
    expect(summary.theory.cancelledCount).toBe(1);
    expect(summary.theory.pendingCount).toBe(1);
    expect(summary.theory.totalEligibleSessions).toBe(2);
    expect(summary.theory.percentage).toBe(50);

    expect(summary.practical.presentCount).toBe(2);
    expect(summary.practical.totalEligibleSessions).toBe(2);
    expect(summary.practical.percentage).toBe(100);

    expect(summary.overall.presentCount).toBe(3);
    expect(summary.overall.absentCount).toBe(1);
    expect(summary.overall.totalEligibleSessions).toBe(4);
    expect(summary.overall.percentage).toBe(75);
    expect(summary.overall.isOnTrack).toBe(true);
    expect(summary.overall.safeBunks).toBe(0);
  });

  it('respects batch filtering, marks unrecorded schedule slots as NOT_MARKED, and excludes holidays', () => {
    const records: AttendanceRecord[] = [
      {
        id: '2026-12-07__slot-dbms-th__CS501',
        semesterId: SEM.id,
        subjectId: SUB_DBMS.id,
        slotId: 'slot-dbms-th',
        date: '2026-12-07',
        status: 'PRESENT',
        slotType: 'lecture',
        subjectCode: SUB_DBMS.code,
        subjectName: SUB_DBMS.name,
        markedAt: STAMP,
        updatedAt: STAMP,
      },
      {
        id: '2026-12-08__slot-os-tut__CS502',
        semesterId: SEM.id,
        subjectId: SUB_OS.id,
        slotId: 'slot-os-tut',
        date: '2026-12-08',
        status: 'ABSENT',
        slotType: 'tutorial',
        subjectCode: SUB_OS.code,
        subjectName: SUB_OS.name,
        markedAt: STAMP,
        updatedAt: STAMP,
      },
    ];

    const holidays: AcademicHoliday[] = [
      {
        id: 'hol-dec-14',
        semesterId: SEM.id,
        date: '2026-12-14', // Monday
        title: 'University Day',
        createdAt: STAMP,
        updatedAt: STAMP,
      },
    ];

    const sessions = buildEngineSessionsFromSchedule({
      attendanceRecords: records,
      slots: SLOTS,
      subjects: [SUB_DBMS, SUB_OS],
      semesters: [SEM],
      holidays,
      anchorDateISO: '2026-12-15', // Tuesday
      lookbackDays: 14,
      semesterStartDate: SEM.startDate,
      filters: { division: 'P', batch: 'P1' },
    });

    // Dec 14 holiday must emit zero pending slots; P2 lab must never appear for P1 student.
    expect(sessions.some((s) => s.id === 'pending__2026-12-14__slot-dbms-th')).toBe(false);
    expect(sessions.some((s) => s.id === 'pending__2026-12-07__slot-dbms-lab-p2')).toBe(false);
    // Dec 07 P1 lab was scheduled and unrecorded => NOT_MARKED pending session.
    expect(sessions.some((s) => s.id === 'pending__2026-12-07__slot-dbms-lab-p1' && s.status === 'NOT_MARKED')).toBe(true);
    // Dec 15 Tuesday tutorial was scheduled and unrecorded => NOT_MARKED pending session.
    expect(sessions.some((s) => s.id === 'pending__2026-12-15__slot-os-tut' && s.status === 'NOT_MARKED')).toBe(true);

    const report = calculateOverallAttendanceReport({
      sessions,
      subjects: [SUB_DBMS, SUB_OS],
    });
    // Recorded: 1 Present (DBMS), 1 Absent (OS) => 50% overall; P2 and holiday do not affect counts.
    expect(report.overall.presentCount).toBe(1);
    expect(report.overall.absentCount).toBe(1);
    expect(report.overall.totalEligibleSessions).toBe(2);
    expect(report.overall.percentage).toBe(50);
  });

  it('filters weekly/monthly report ranges and renders printable PDF HTML safely', () => {
    const state: AppPersistedState = {
      version: 1,
      profile: {
        id: 'profile',
        studentName: 'Vishvam',
        collegeName: 'LDRP',
        department: 'CE',
        semester: SEM.name,
        division: 'P',
        batch: 'P1',
        academicYear: '2026-27',
        defaultTargetPercentage: 75,
        onboardingCompleted: true,
        createdAt: STAMP,
        updatedAt: STAMP,
      },
      semesters: [SEM],
      subjects: [SUB_DBMS, SUB_OS],
      slots: SLOTS,
      attendanceRecords: [
        {
          id: '2026-12-07__slot-dbms-th__CS501',
          semesterId: SEM.id,
          subjectId: SUB_DBMS.id,
          slotId: 'slot-dbms-th',
          date: '2026-12-07',
          status: 'PRESENT',
          slotType: 'lecture',
          subjectCode: SUB_DBMS.code,
          subjectName: SUB_DBMS.name,
          markedAt: STAMP,
          updatedAt: STAMP,
        },
        {
          id: '2026-12-14__slot-dbms-th__CS501',
          semesterId: SEM.id,
          subjectId: SUB_DBMS.id,
          slotId: 'slot-dbms-th',
          date: '2026-12-14',
          status: 'ABSENT',
          slotType: 'lecture',
          subjectCode: SUB_DBMS.code,
          subjectName: SUB_DBMS.name,
          markedAt: STAMP,
          updatedAt: STAMP,
        },
      ],
      holidays: [],
      exceptions: [],
      settings: {
        theme: 'light',
        splitTheoryPractical: true,
        lowAttendanceAlerts: true,
      },
    };

    const weeklyReport = buildAttendanceReport(
      state,
      {
        ...DEFAULT_REPORT_FILTERS,
        semesterId: SEM.id,
        startDate: '2026-12-14',
        endDate: '2026-12-15',
      },
      { todayISO: '2026-12-15' },
    );

    expect(weeklyReport.sessions.every((s) => s.date >= '2026-12-14' && s.date <= '2026-12-15')).toBe(true);
    expect(weeklyReport.attendance.overall.presentCount).toBe(0);
    expect(weeklyReport.attendance.overall.absentCount).toBe(1);

    const html = buildAttendanceReportHtml(weeklyReport);
    expect(html).toContain('AttendanceOS');
    expect(html).toContain('Vishvam');
    expect(html).toContain('CS501');
  });

  it('computes full-semester lookback consistently so unmarked sessions older than 7 days match reports', () => {
    // Semester starts 2026-12-01 (Tuesday); anchor is 2026-12-15 (15 inclusive days).
    const lookback = computeSemesterLookbackDays('2026-12-15', '2026-12-01');
    expect(lookback).toBe(15);
    expect(computeSemesterLookbackDays('2026-11-30', '2026-12-01')).toBe(0);
    expect(computeSemesterLookbackDays('2026-12-15', undefined, 30)).toBe(30);

    const subjectSessions = buildEngineSessionsFromSchedule({
      attendanceRecords: [],
      slots: SLOTS,
      subjects: [SUB_DBMS, SUB_OS],
      semesters: [SEM],
      holidays: [],
      exceptions: [],
      anchorDateISO: '2026-12-15',
      lookbackDays: lookback,
      semesterStartDate: SEM.startDate,
      filters: { division: 'P', batch: 'P1' },
    });

    const subjBreakdown = calculateSubjectAttendance(subjectSessions, SUB_DBMS.id, {
      subjectCode: SUB_DBMS.code,
      subjectName: SUB_DBMS.name,
      accentColor: SUB_DBMS.color,
    });

    // Both Dec 07 and Dec 14 Mondays (1 theory + 1 P1 lab each) fall within 15-day full-semester lookback -> 4 Not Marked slots (vs 2 if truncated to 7 days).
    expect(subjBreakdown.overall.pendingCount).toBe(4);
    expect(subjBreakdown.theory.pendingCount).toBe(2);
    expect(subjBreakdown.practical.pendingCount).toBe(2);
  });
});
