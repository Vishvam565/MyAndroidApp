import { describe, expect, it } from 'vitest';

import {
  calculateOverallAttendanceReport,
  type AttendanceEngineSession,
} from './attendanceCalculationEngine';
import { buildAttendanceWarnings } from './attendanceWarnings';

describe('Dashboard Attendance Warnings & Threshold Explanations', () => {
  it('explains why attendance is low, shows counted sessions, and excludes cancelled/unmarked sessions', () => {
    const sessions: AttendanceEngineSession[] = [
      {
        subjectId: 'sub-1',
        subjectCode: 'CS301',
        subjectName: 'Operating Systems',
        date: '2026-12-01',
        status: 'PRESENT',
        slotType: 'lecture',
      },
      {
        subjectId: 'sub-1',
        subjectCode: 'CS301',
        subjectName: 'Operating Systems',
        date: '2026-12-02',
        status: 'ABSENT',
        slotType: 'lecture',
      },
      {
        subjectId: 'sub-1',
        subjectCode: 'CS301',
        subjectName: 'Operating Systems',
        date: '2026-12-03',
        status: 'ABSENT',
        slotType: 'lab',
      },
      {
        subjectId: 'sub-1',
        subjectCode: 'CS301',
        subjectName: 'Operating Systems',
        date: '2026-12-04',
        status: 'CANCELLED',
        slotType: 'lecture',
      },
      {
        subjectId: 'sub-1',
        subjectCode: 'CS301',
        subjectName: 'Operating Systems',
        date: '2026-12-05',
        status: 'NOT_MARKED',
        slotType: 'lecture',
      },
    ];

    const report = calculateOverallAttendanceReport({
      sessions,
      defaultTargetPercentage: 75,
    });

    const warnings = buildAttendanceWarnings(report, 75);
    expect(warnings.length).toBeGreaterThanOrEqual(4); // Overall, Theory, Practical, CS301

    const overallWarn = warnings.find((w) => w.scope === 'overall')!;
    expect(overallWarn.countedSessions).toBe(3); // 1 Present + 2 Absent; Cancelled & Pending excluded
    expect(overallWarn.presentCount).toBe(1);
    expect(overallWarn.absentCount).toBe(2);
    expect(overallWarn.cancelledCount).toBe(1);
    expect(overallWarn.pendingCount).toBe(1);
    expect(overallWarn.percentage).toBe(33.33);
    expect(overallWarn.explanation).toContain('2 absences out of 3 counted sessions');
    expect(overallWarn.explanation).toContain('1 cancelled & 1 unmarked excluded');
    expect(overallWarn.recoveryHint).toContain('Attend the next 5 consecutive classes');
  });

  it('respects configurable threshold (e.g., 75% safe vs 85% warning)', () => {
    // 4/5 = 80%
    const sessions: AttendanceEngineSession[] = [
      {
        subjectId: 's1',
        subjectCode: 'CS1',
        subjectName: 'AI',
        date: '2026-12-01',
        status: 'PRESENT',
      },
      {
        subjectId: 's1',
        subjectCode: 'CS1',
        subjectName: 'AI',
        date: '2026-12-02',
        status: 'PRESENT',
      },
      {
        subjectId: 's1',
        subjectCode: 'CS1',
        subjectName: 'AI',
        date: '2026-12-03',
        status: 'PRESENT',
      },
      {
        subjectId: 's1',
        subjectCode: 'CS1',
        subjectName: 'AI',
        date: '2026-12-04',
        status: 'PRESENT',
      },
      {
        subjectId: 's1',
        subjectCode: 'CS1',
        subjectName: 'AI',
        date: '2026-12-05',
        status: 'ABSENT',
      },
    ];

    const report75 = calculateOverallAttendanceReport({ sessions, defaultTargetPercentage: 75 });
    expect(buildAttendanceWarnings(report75, 75)).toHaveLength(0);

    const report85 = calculateOverallAttendanceReport({ sessions, defaultTargetPercentage: 85 });
    const warnings85 = buildAttendanceWarnings(report85, 85);
    expect(warnings85.length).toBeGreaterThan(0);
    expect(warnings85[0]?.threshold).toBe(85);
    expect(warnings85[0]?.deficitPercent).toBe(5);
  });
});
