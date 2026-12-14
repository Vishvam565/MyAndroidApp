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

  it('escapes long student and subject names, enforces AttendanceOS-only branding without collegeName, and includes all report sections', () => {
    const longName = `${'Advanced Systems & Distributed Computing '.repeat(5)}<script>`;
    const state = makeState({
      profile: {
        ...makeState().profile!,
        studentName: longName,
        collegeName: 'Secret Private Institute Name',
      },
      subjects: [makeSubject('cs301', 'sem-3', longName)],
    });
    const report = buildAttendanceReport(state, { ...baseFilters, semesterId: 'sem-3' }, { todayISO: '2025-03-03' });
    const html = buildAttendanceReportHtml(report);
    expect(html).toContain('AttendanceOS');
    expect(html).toContain('ATTENDANCE REPORT');
    expect(html).toContain('Student Information');
    expect(html).toContain('Overall Attendance');
    expect(html).toContain('Subject-wise Attendance');
    expect(html).toContain('Theory &amp; Practical Breakdown');
    expect(html).toContain('Attendance Warnings');
    expect(html).toContain('Holidays &amp; Cancelled Classes');
    expect(html).toContain('Detailed Attendance History');
    expect(html).toContain('Report Summary');
    expect(html).toContain('Present ÷ (Present + Absent) × 100');
    expect(html).toContain('This report is generated from user-maintained attendance records and is not an official college attendance certificate.');
    expect(html).not.toContain('Secret Private Institute Name');
    expect(html).toContain('&lt;script&gt;');
    expect(html).not.toContain('<script>');
  });

  it('covers theory-only, theory+practical split, holidays, cancelled classes, unmarked sessions, zero-attendance subjects, and missing student info', () => {
    const state = makeState({
      profile: {
        id: 'profile',
        collegeName: 'Engineering College',
        department: 'CE',
        semester: 'Semester 4',
        division: 'A',
        batch: 'B1',
        academicYear: '2025-26',
        defaultTargetPercentage: 75,
        onboardingCompleted: true,
        createdAt: stamp,
        updatedAt: stamp,
      },
      subjects: [
        makeSubject('cs401', 'sem-4', 'Computer Networks'),
        makeSubject('cs402', 'sem-4', 'Empty Course'),
      ],
      slots: [
        {
          id: 'slot-th',
          semesterId: 'sem-4',
          subjectId: 'cs401',
          dayOfWeek: 1,
          startTime: '09:00',
          endTime: '10:00',
          room: 'C-201',
          division: 'A',
          slotType: 'lecture',
          isVerified: true,
          createdAt: stamp,
          updatedAt: stamp,
        },
        {
          id: 'slot-lab',
          semesterId: 'sem-4',
          subjectId: 'cs401',
          dayOfWeek: 1,
          startTime: '11:00',
          endTime: '13:00',
          room: 'Lab-2',
          division: 'A',
          batch: 'B1',
          slotType: 'lab',
          isVerified: true,
          createdAt: stamp,
          updatedAt: stamp,
        },
      ],
      attendanceRecords: [
        makeRecord('r1', 'sem-4', 'cs401', 'PRESENT', 'lecture', '2025-03-03'),
        makeRecord('r2', 'sem-4', 'cs401', 'ABSENT', 'lab', '2025-03-03'),
        makeRecord('r3', 'sem-4', 'cs401', 'CANCELLED', 'lecture', '2025-03-04'),
      ],
      holidays: [
        {
          id: 'hol-1',
          semesterId: 'sem-4',
          date: '2025-03-10',
          title: 'Foundation Day',
          createdAt: stamp,
        },
      ],
      exceptions: [
        {
          id: 'exc-1',
          semesterId: 'sem-4',
          date: '2025-03-17',
          slotId: 'slot-lab',
          subjectId: 'cs401',
          type: 'cancelled',
          reason: 'Faculty workshop',
          createdAt: stamp,
          updatedAt: stamp,
        },
      ],
    });

    const report = buildAttendanceReport(
      state,
      { ...DEFAULT_REPORT_FILTERS, semesterId: 'sem-4' },
      { todayISO: '2025-03-20', generatedAt: new Date(stamp) },
    );

    expect(report.holidays).toHaveLength(1);
    expect(report.holidays[0]?.title).toBe('Foundation Day');
    expect(report.cancelledEntries.length).toBeGreaterThanOrEqual(2);
    expect(report.attendance.overall.presentCount).toBe(1);
    expect(report.attendance.overall.absentCount).toBe(1);
    expect(report.attendance.overall.totalEligibleSessions).toBe(2);
    expect(report.attendance.overall.percentage).toBe(50);
    expect(report.attendance.theory.percentage).toBe(100);
    expect(report.attendance.practical.percentage).toBe(0);

    // Unmarked scheduled sessions appear as NOT_MARKED, while Holiday date 2025-03-10 is skipped
    expect(report.attendance.overall.pendingCount).toBeGreaterThan(0);
    expect(report.sessions.some((s) => s.date === '2025-03-10')).toBe(false);

    // Zero-attendance subject included in breakdown and notices
    const emptySub = report.attendance.subjects.find((s) => s.subjectId === 'cs402');
    expect(emptySub?.overall.totalEligibleSessions).toBe(0);
    expect(report.subjectNoticeSummaries.some((n) => n.subjectId === 'cs402' && n.noData)).toBe(true);

    // Chronological ordering check
    for (let i = 1; i < report.sessions.length; i += 1) {
      expect(report.sessions[i].date >= report.sessions[i - 1].date).toBe(true);
    }

    const html = buildAttendanceReportHtml(report);
    expect(html).not.toContain('<b>Student Name</b>');
    expect(html).not.toContain('Engineering College');
    expect(html).toContain('Foundation Day');
    expect(html).toContain('Faculty workshop');
    expect(html).toContain('C-201');
    expect(html).toContain('B1');
  });
});
