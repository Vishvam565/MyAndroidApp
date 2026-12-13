import { describe, expect, it } from 'vitest';

import type { AppPersistedState, AttendanceRecord, Semester, Subject } from '@/types/domain';
import {
  buildAttendanceReport,
  buildAttendanceReportHtml,
  DEFAULT_REPORT_FILTERS,
} from './attendanceReportPdf';

const stamp = '2026-01-01T00:00:00.000Z';

function makeSemester(id: string, name: string, yearStart: string): Semester {
  return {
    id,
    name,
    startDate: `${yearStart}-01-01`,
    endDate: `${yearStart}-12-31`,
    isActive: id === 'sem-4',
    createdAt: stamp,
    updatedAt: stamp,
  };
}

function makeSubject(id: string, semesterId: string, name = id): Subject {
  return {
    id,
    semesterId,
    code: id.toUpperCase(),
    name,
    color: '#285900',
    targetPercentage: 75,
    createdAt: stamp,
    updatedAt: stamp,
  };
}

function makeRecord(
  id: string,
  semesterId: string,
  subjectId: string,
  status: AttendanceRecord['status'],
  slotType: NonNullable<AttendanceRecord['slotType']> = 'lecture',
  date = '2025-03-03',
): AttendanceRecord {
  return {
    id,
    semesterId,
    subjectId,
    slotId: `slot-${id}`,
    date,
    status,
    slotType,
    subjectCode: subjectId.toUpperCase(),
    subjectName: subjectId,
    markedAt: stamp,
    updatedAt: stamp,
    notes: id === 'present-note' ? 'Reviewed after class' : undefined,
  };
}

function makeState(overrides: Partial<AppPersistedState> = {}): AppPersistedState {
  return {
    version: 1,
    profile: {
      id: 'profile',
      studentName: 'Test Student',
      collegeName: 'Test College',
      department: 'Computing',
      semester: 'Semester 4',
      division: 'A',
      batch: 'B1',
      academicYear: '2025-26',
      defaultTargetPercentage: 75,
      onboardingCompleted: true,
      createdAt: stamp,
      updatedAt: stamp,
    },
    semesters: [
      makeSemester('sem-3', 'Semester 3 · 2024-25', '2024'),
      makeSemester('sem-4', 'Semester 4 · 2025-26', '2025'),
    ],
    subjects: [
      makeSubject('cs301', 'sem-3', 'Algorithms'),
      makeSubject('cs401', 'sem-4', 'Computer Networks'),
    ],
    slots: [],
    attendanceRecords: [
      makeRecord('present-note', 'sem-3', 'cs301', 'PRESENT'),
      makeRecord('absent', 'sem-3', 'cs301', 'ABSENT'),
      makeRecord('cancelled', 'sem-3', 'cs301', 'CANCELLED'),
      makeRecord('lab-present', 'sem-4', 'cs401', 'PRESENT', 'lab'),
    ],
    holidays: [],
    exceptions: [],
    settings: { theme: 'light', splitTheoryPractical: true, lowAttendanceAlerts: true },
    ...overrides,
  };
}

describe('AttendanceOS report data and PDF HTML', () => {
  const baseFilters = {
    ...DEFAULT_REPORT_FILTERS,
    startDate: '2025-03-03',
    endDate: '2025-03-03',
  };

  it('returns a clean empty report when no profile or attendance matches', () => {
    const report = buildAttendanceReport(
      makeState({ profile: null, attendanceRecords: [], semesters: [] }),
      DEFAULT_REPORT_FILTERS,
      { todayISO: '2025-03-03', generatedAt: new Date(stamp) },
    );
    expect(report.student).toBeNull();
    expect(report.sessions).toHaveLength(0);
    expect(report.attendance.overall.totalEligibleSessions).toBe(0);
    expect(report.attendance.overall.percentage).toBe(0);
  });

  it('keeps Semester 3 and Semester 4 records separate and calculates the shared totals', () => {
    const state = makeState();
    const all = buildAttendanceReport(state, baseFilters, { todayISO: '2025-03-03' });
    expect(all.sessions).toHaveLength(4);
    expect(all.attendance.overall.presentCount).toBe(2);
    expect(all.attendance.overall.absentCount).toBe(1);
    expect(all.attendance.overall.cancelledCount).toBe(1);
    expect(all.attendance.overall.totalEligibleSessions).toBe(3);
    expect(all.attendance.overall.percentage).toBe(66.67);

    const sem3 = buildAttendanceReport(state, { ...baseFilters, semesterId: 'sem-3' }, { todayISO: '2025-03-03' });
    const sem4 = buildAttendanceReport(state, { ...baseFilters, semesterId: 'sem-4' }, { todayISO: '2025-03-03' });
    expect(sem3.sessions.every((session) => session.semesterName.includes('Semester 3'))).toBe(true);
    expect(sem3.sessions).toHaveLength(3);
    expect(sem4.sessions).toHaveLength(1);
    expect(sem4.attendance.overall.percentage).toBe(100);
  });

  it('applies academic year, date, subject, category, and status filters consistently', () => {
    const state = makeState();
    const year = buildAttendanceReport(state, { ...baseFilters, academicYear: '2024-25' }, { todayISO: '2025-03-03' });
    expect(year.sessions).toHaveLength(3);

    const subject = buildAttendanceReport(state, { ...baseFilters, subjectId: 'cs401' }, { todayISO: '2025-03-03' });
    expect(subject.sessions).toHaveLength(1);
    expect(subject.attendance.overall.presentCount).toBe(1);

    const theory = buildAttendanceReport(state, { ...baseFilters, semesterId: 'sem-3', category: 'THEORY' }, { todayISO: '2025-03-03' });
    const practical = buildAttendanceReport(state, { ...baseFilters, category: 'PRACTICAL' }, { todayISO: '2025-03-03' });
    expect(theory.sessions.every((session) => session.slotType !== 'lab')).toBe(true);
    expect(practical.sessions.map((session) => session.id)).toEqual(['lab-present']);
    expect(practical.attendance.overall.percentage).toBe(100);

    const absent = buildAttendanceReport(state, { ...baseFilters, status: 'ABSENT' }, { todayISO: '2025-03-03' });
    expect(absent.sessions.map((session) => session.status)).toEqual(['ABSENT']);
    expect(absent.attendance.overall.percentage).toBe(0);
    expect(absent.attendance.overall.absentCount).toBe(1);

    const noDateMatch = buildAttendanceReport(state, { ...baseFilters, startDate: '2025-04-01', endDate: '2025-04-30' }, { todayISO: '2025-04-30' });
    expect(noDateMatch.sessions).toHaveLength(0);
  });

  it('counts a long attendance history without mutating source records', () => {
    const records = Array.from({ length: 420 }, (_, index) => {
      const date = new Date(Date.UTC(2024, 0, 1 + index)).toISOString().slice(0, 10);
      return makeRecord(`history-${index}`, 'sem-3', 'cs301', index % 4 === 0 ? 'ABSENT' : 'PRESENT', 'lecture', date);
    });
    const state = makeState({ attendanceRecords: records });
    const originalJson = JSON.stringify(state.attendanceRecords);
    const report = buildAttendanceReport(state, DEFAULT_REPORT_FILTERS, { todayISO: '2026-01-01' });
    expect(report.sessions).toHaveLength(records.length);
    expect(report.attendance.overall.totalEligibleSessions).toBe(records.length);
    expect(JSON.stringify(state.attendanceRecords)).toBe(originalJson);
  });

  it('escapes long student and subject names and includes notes, calculation disclosure, and page sections', () => {
    const longName = `${'Advanced Systems & Distributed Computing '.repeat(5)}<script>`;
    const state = makeState({
      profile: { ...makeState().profile!, studentName: longName, collegeName: longName },
      subjects: [makeSubject('cs301', 'sem-3', longName)],
    });
    const report = buildAttendanceReport(state, { ...baseFilters, semesterId: 'sem-3' }, { todayISO: '2025-03-03' });
    const html = buildAttendanceReportHtml(report);
    expect(html).toContain('Attendance Summary');
    expect(html).toContain('Subject-wise Attendance');
    expect(html).toContain('Detailed Attendance History');
    expect(html).toContain('Present ÷ (Present + Absent) × 100');
    expect(html).toContain('Reviewed after class');
    expect(html).toContain('&lt;script&gt;');
    expect(html).not.toContain('<script>');
  });
});
