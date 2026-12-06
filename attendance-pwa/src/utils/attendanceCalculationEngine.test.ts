import { describe, expect, it } from 'vitest';

import type { AttendanceRecord, Subject, TimetableSlot } from '@/types';

import {
  buildEngineSessionsFromSchedule,
  calculateAttendanceMetrics,
  calculateOverallAttendanceReport,
  calculateSubjectAttendance,
  filterEngineSessions,
  type AttendanceEngineSession,
} from './attendanceCalculationEngine';

describe('Independent Attendance Calculation Engine', () => {
  it('handles zero-session scenarios without division by zero', () => {
    const empty = calculateAttendanceMetrics([]);
    expect(empty.percentage).toBe(0);
    expect(empty.hasEligibleSessions).toBe(false);
    expect(empty.presentCount).toBe(0);
    expect(empty.absentCount).toBe(0);
    expect(empty.cancelledCount).toBe(0);
    expect(empty.pendingCount).toBe(0);
    expect(empty.totalEligibleSessions).toBe(0);

    const onlyCancelledAndPending = calculateAttendanceMetrics([
      { subjectId: 's1', date: '2026-12-01', status: 'CANCELLED', slotType: 'lecture' },
      { subjectId: 's1', date: '2026-12-02', status: 'CANCELLED', slotType: 'lab' },
      { subjectId: 's1', date: '2026-12-03', status: 'NOT_MARKED', slotType: 'lecture' },
      { subjectId: 's1', date: '2026-12-04', status: 'NOT_MARKED', slotType: 'lab' },
    ]);

    expect(onlyCancelledAndPending.percentage).toBe(0);
    expect(onlyCancelledAndPending.hasEligibleSessions).toBe(false);
    expect(onlyCancelledAndPending.cancelledCount).toBe(2);
    expect(onlyCancelledAndPending.pendingCount).toBe(2);
    expect(onlyCancelledAndPending.totalEligibleSessions).toBe(0);

    const allAbsent = calculateAttendanceMetrics([
      { subjectId: 's1', date: '2026-12-01', status: 'ABSENT' },
      { subjectId: 's1', date: '2026-12-02', status: 'ABSENT' },
    ]);
    expect(allAbsent.percentage).toBe(0);
    expect(allAbsent.hasEligibleSessions).toBe(true);
    expect(allAbsent.totalEligibleSessions).toBe(2);
    expect(allAbsent.isOnTrack).toBe(false);
    expect(allAbsent.classesNeededToRecover).toBe(6);

    const allPresent = calculateAttendanceMetrics([
      { subjectId: 's1', date: '2026-12-01', status: 'PRESENT' },
      { subjectId: 's1', date: '2026-12-02', status: 'PRESENT' },
      { subjectId: 's1', date: '2026-12-03', status: 'PRESENT' },
    ]);
    expect(allPresent.percentage).toBe(100);
    expect(allPresent.hasEligibleSessions).toBe(true);
    expect(allPresent.totalEligibleSessions).toBe(3);
  });

  it('never averages subject percentages to calculate overall attendance', () => {
    // Subject A: 9/10 = 90%
    // Subject B: 0/1 = 0%
    // Naive average of percentages would be (90 + 0) / 2 = 45%.
    // Actual session count formula must be 9 / (9 + 1) * 100 = 90%.
    const sessions: AttendanceEngineSession[] = [
      ...Array.from({ length: 9 }, (_, i) => ({
        subjectId: 'sub-a',
        subjectCode: 'CS301',
        subjectName: 'OS',
        date: `2026-12-0${i + 1}`,
        status: 'PRESENT' as const,
        slotType: 'lecture' as const,
      })),
      {
        subjectId: 'sub-a',
        subjectCode: 'CS301',
        subjectName: 'OS',
        date: '2026-12-10',
        status: 'ABSENT',
        slotType: 'lecture',
      },
      {
        subjectId: 'sub-b',
        subjectCode: 'CS302',
        subjectName: 'DBMS',
        date: '2026-12-10',
        status: 'ABSENT',
        slotType: 'lab',
      },
    ];

    const report = calculateOverallAttendanceReport({ sessions });

    expect(report.subjects).toHaveLength(2);
    const subA = report.subjects.find((s) => s.subjectId === 'sub-a')!;
    const subB = report.subjects.find((s) => s.subjectId === 'sub-b')!;

    expect(subA.overall.percentage).toBe(90);
    expect(subB.overall.percentage).toBe(0);
    // Actual session count: 9 / (9 + 2) * 100 = 81.82% (NOT naive average (90 + 0) / 2 = 45%)
    expect(report.overall.percentage).toBe(81.82);
    expect(report.overall.presentCount).toBe(9);
    expect(report.overall.absentCount).toBe(2);
    expect(report.overall.totalEligibleSessions).toBe(11);
  });

  it('computes exact overall, theory, practical, and subject formulas with actual session counts', () => {
    // Subject 1: Theory 3/4 (75%), Practical 2/2 (100%) -> Subject Overall = 5/6 = 83.33%
    // Subject 2: Theory 1/2 (50%), Practical 0/2 (0%)  -> Subject Overall = 1/4 = 25%
    // Overall Theory = 4/6 = 66.67%
    // Overall Practical = 2/4 = 50%
    // Overall All = 6/10 = 60%
    const sessions: AttendanceEngineSession[] = [
      { subjectId: 's1', date: '2026-12-01', status: 'PRESENT', slotType: 'lecture' },
      { subjectId: 's1', date: '2026-12-02', status: 'PRESENT', slotType: 'lecture' },
      { subjectId: 's1', date: '2026-12-03', status: 'PRESENT', slotType: 'tutorial' },
      { subjectId: 's1', date: '2026-12-04', status: 'ABSENT', slotType: 'lecture' },
      { subjectId: 's1', date: '2026-12-05', status: 'PRESENT', slotType: 'lab' },
      { subjectId: 's1', date: '2026-12-06', status: 'PRESENT', slotType: 'lab' },
      // Cancelled & Pending must be excluded from eligible count
      { subjectId: 's1', date: '2026-12-07', status: 'CANCELLED', slotType: 'lecture' },
      { subjectId: 's1', date: '2026-12-08', status: 'NOT_MARKED', slotType: 'lab' },

      { subjectId: 's2', date: '2026-12-01', status: 'PRESENT', slotType: 'lecture' },
      { subjectId: 's2', date: '2026-12-02', status: 'ABSENT', slotType: 'lecture' },
      { subjectId: 's2', date: '2026-12-03', status: 'ABSENT', slotType: 'lab' },
      { subjectId: 's2', date: '2026-12-04', status: 'ABSENT', slotType: 'lab' },
      { subjectId: 's2', date: '2026-12-05', status: 'NOT_MARKED', slotType: 'lecture' },
    ];

    const report = calculateOverallAttendanceReport({ sessions });

    expect(report.overall.presentCount).toBe(6);
    expect(report.overall.absentCount).toBe(4);
    expect(report.overall.cancelledCount).toBe(1);
    expect(report.overall.pendingCount).toBe(2);
    expect(report.overall.totalEligibleSessions).toBe(10);
    expect(report.overall.percentage).toBe(60);

    expect(report.theory.presentCount).toBe(4);
    expect(report.theory.absentCount).toBe(2);
    expect(report.theory.totalEligibleSessions).toBe(6);
    expect(report.theory.percentage).toBe(66.67);

    expect(report.practical.presentCount).toBe(2);
    expect(report.practical.absentCount).toBe(2);
    expect(report.practical.totalEligibleSessions).toBe(4);
    expect(report.practical.percentage).toBe(50);

    expect(report.pendingSessions).toHaveLength(2);

    const s1 = calculateSubjectAttendance(sessions, 's1');
    expect(s1.overall.percentage).toBe(83.33);
    expect(s1.theory.percentage).toBe(75);
    expect(s1.practical.percentage).toBe(100);
    expect(s1.overall.cancelledCount).toBe(1);
    expect(s1.overall.pendingCount).toBe(1);
  });

  it('supports date-range filtering and theory/practical filtering including edge cases', () => {
    const sessions: AttendanceEngineSession[] = [
      { subjectId: 's1', date: '2026-11-25', status: 'ABSENT', slotType: 'lecture' },
      { subjectId: 's1', date: '2026-12-01', status: 'PRESENT', slotType: 'lecture' },
      { subjectId: 's1', date: '2026-12-03', status: 'PRESENT', slotType: 'lab' },
      { subjectId: 's1', date: '2026-12-05', status: 'ABSENT', slotType: 'lab' },
      { subjectId: 's1', date: '2026-12-10', status: 'PRESENT', slotType: 'lecture' },
    ];

    const dec1To5 = calculateOverallAttendanceReport({
      sessions,
      filter: { startDate: '2026-12-01', endDate: '2026-12-05' },
    });
    expect(dec1To5.overall.totalEligibleSessions).toBe(3);
    expect(dec1To5.overall.presentCount).toBe(2);
    expect(dec1To5.overall.percentage).toBe(66.67);

    const practicalOnly = filterEngineSessions(sessions, {
      startDate: '2026-12-01',
      endDate: '2026-12-05',
      category: 'PRACTICAL',
    });
    expect(practicalOnly).toHaveLength(2);
    expect(calculateAttendanceMetrics(practicalOnly).percentage).toBe(50);

    const theoryOnly = filterEngineSessions(sessions, {
      startDate: '2026-12-01',
      endDate: '2026-12-10',
      category: 'THEORY',
    });
    expect(theoryOnly).toHaveLength(2);
    expect(calculateAttendanceMetrics(theoryOnly).percentage).toBe(100);

    // Reversed date range returns empty safely without division by zero
    const reversed = calculateOverallAttendanceReport({
      sessions,
      filter: { startDate: '2026-12-10', endDate: '2026-12-01' },
    });
    expect(reversed.overall.totalEligibleSessions).toBe(0);
    expect(reversed.overall.percentage).toBe(0);
    expect(reversed.overall.hasEligibleSessions).toBe(false);
  });

  it('merges AttendanceRecords with pending scheduled classes without duplicating marked slots', () => {
    const subjects: Subject[] = [
      {
        id: 'sub-1',
        semesterId: 'sem-1',
        code: 'CS301',
        name: 'Operating Systems',
        color: '#4f46e5',
        targetPercentage: 75,
        createdAt: '2026-12-01T00:00:00Z',
        updatedAt: '2026-12-01T00:00:00Z',
      },
    ];

    const slots: TimetableSlot[] = [
      {
        id: 'slot-mon-1',
        semesterId: 'sem-1',
        subjectId: 'sub-1',
        dayOfWeek: 1, // Monday
        startTime: '09:00',
        endTime: '10:00',
        slotType: 'lecture',
        isVerified: true,
        createdAt: '2026-12-01T00:00:00Z',
        updatedAt: '2026-12-01T00:00:00Z',
      },
      {
        id: 'slot-mon-2',
        semesterId: 'sem-1',
        subjectId: 'sub-1',
        dayOfWeek: 1, // Monday
        startTime: '14:00',
        endTime: '16:00',
        slotType: 'lab',
        isVerified: true,
        createdAt: '2026-12-01T00:00:00Z',
        updatedAt: '2026-12-01T00:00:00Z',
      },
    ];

    const attendanceRecords: AttendanceRecord[] = [
      {
        id: 'att-1',
        semesterId: 'sem-1',
        subjectId: 'sub-1',
        slotId: 'slot-mon-1',
        date: '2026-12-07', // Monday
        status: 'PRESENT',
        slotType: 'lecture',
        markedAt: '2026-12-07T09:05:00Z',
        updatedAt: '2026-12-07T09:05:00Z',
      },
    ];

    const engineSessions = buildEngineSessionsFromSchedule({
      attendanceRecords,
      slots,
      subjects,
      anchorDateISO: '2026-12-07',
      lookbackDays: 0,
    });

    // 1 marked PRESENT + 1 un-marked lab pending NOT_MARKED = 2 total (no duplicate for slot-mon-1)
    expect(engineSessions).toHaveLength(2);
    const report = calculateOverallAttendanceReport({ sessions: engineSessions, subjects });
    expect(report.overall.presentCount).toBe(1);
    expect(report.overall.pendingCount).toBe(1);
    expect(report.overall.totalEligibleSessions).toBe(1);
    expect(report.overall.percentage).toBe(100);
  });
});
