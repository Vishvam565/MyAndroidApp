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
    endDate: `${Number(yearStart) + 1}-06-30`,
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

  it('excludes pre-semester-start attendance, holidays, and unrecorded slots while keeping all attendance from semester start onward', () => {
    const sem14: Semester = {
      id: 'sem-14',
      name: 'Semester 4',
      startDate: '2026-12-14',
      endDate: '2027-05-14',
      isActive: true,
      createdAt: stamp,
      updatedAt: stamp,
    };

    const state = makeState({
      semesters: [sem14],
      subjects: [makeSubject('cs401', 'sem-14', 'Operating Systems')],
      slots: [
        {
          id: 'slot-mon',
          semesterId: 'sem-14',
          subjectId: 'cs401',
          dayOfWeek: 1,
          startTime: '09:00',
          endTime: '10:00',
          division: 'A',
          slotType: 'lecture',
          isVerified: true,
          createdAt: stamp,
          updatedAt: stamp,
        },
        {
          id: 'slot-tue',
          semesterId: 'sem-14',
          subjectId: 'cs401',
          dayOfWeek: 2,
          startTime: '10:00',
          endTime: '11:00',
          division: 'A',
          slotType: 'lecture',
          isVerified: true,
          createdAt: stamp,
          updatedAt: stamp,
        },
      ],
      attendanceRecords: [
        makeRecord('before-1', 'sem-14', 'cs401', 'ABSENT', 'lecture', '2026-12-07'),
        makeRecord('before-2', 'sem-14', 'cs401', 'PRESENT', 'lecture', '2026-12-13'),
        makeRecord('on-start', 'sem-14', 'cs401', 'PRESENT', 'lecture', '2026-12-14'),
        makeRecord('after-start', 'sem-14', 'cs401', 'PRESENT', 'lecture', '2026-12-15'),
      ],
      holidays: [
        {
          id: 'hol-before',
          semesterId: 'sem-14',
          date: '2026-12-10',
          title: 'Pre-Semester Holiday',
          createdAt: stamp,
        },
        {
          id: 'hol-after',
          semesterId: 'sem-14',
          date: '2026-12-16',
          title: 'Semester Holiday',
          createdAt: stamp,
        },
      ],
    });

    const report = buildAttendanceReport(
      state,
      { ...DEFAULT_REPORT_FILTERS, semesterId: 'sem-14' },
      { todayISO: '2026-12-16', generatedAt: new Date(stamp) },
    );

    expect(report.sessions.every((s) => s.date >= '2026-12-14')).toBe(true);
    expect(report.sessions.map((s) => s.date)).not.toContain('2026-12-07');
    expect(report.sessions.map((s) => s.date)).not.toContain('2026-12-13');
    expect(report.attendance.overall.presentCount).toBe(2);
    expect(report.attendance.overall.absentCount).toBe(0);
    expect(report.attendance.overall.percentage).toBe(100);
    expect(report.holidays.map((h) => h.title)).toEqual(['Semester Holiday']);

    const html = buildAttendanceReportHtml(report);
    expect(html).not.toContain('07 Dec 2026');
    expect(html).not.toContain('13 Dec 2026');
    expect(html).not.toContain('Pre-Semester Holiday');
    expect(html).toContain('14 Dec 2026');
    expect(html).toContain('15 Dec 2026');
    expect(html).toContain('Semester Holiday');
  });

  it('Test A/C/D/E: filters 14 September start & end boundaries, separates theory/practical, and excludes other semesters', () => {
    const semCurrent: Semester = {
      id: 'sem-sep',
      name: 'Semester 5',
      startDate: '2026-09-14',
      endDate: '2026-09-20',
      isActive: true,
      createdAt: stamp,
      updatedAt: stamp,
    };
    const semOld: Semester = {
      id: 'sem-old',
      name: 'Semester 4',
      startDate: '2026-01-01',
      endDate: '2026-06-30',
      isActive: false,
      createdAt: stamp,
      updatedAt: stamp,
    };

    const state = makeState({
      semesters: [semOld, semCurrent],
      subjects: [
        makeSubject('cs501', 'sem-sep', 'Compiler Design'),
        makeSubject('cs401', 'sem-old', 'Old Semester Subject'),
      ],
      slots: [],
      attendanceRecords: [
        makeRecord('sep-10', 'sem-sep', 'cs501', 'PRESENT', 'lecture', '2026-09-10'),
        makeRecord('sep-13', 'sem-sep', 'cs501', 'ABSENT', 'lecture', '2026-09-13'),
        makeRecord('sep-14', 'sem-sep', 'cs501', 'PRESENT', 'lecture', '2026-09-14'),
        makeRecord('sep-15', 'sem-sep', 'cs501', 'ABSENT', 'lab', '2026-09-15'),
        makeRecord('sep-16', 'sem-sep', 'cs501', 'PRESENT', 'lecture', '2026-09-16'),
        makeRecord('sep-20-end', 'sem-sep', 'cs501', 'PRESENT', 'lab', '2026-09-20'),
        makeRecord('sep-21-after-end', 'sem-sep', 'cs501', 'ABSENT', 'lecture', '2026-09-21'),
        makeRecord('old-sem-rec', 'sem-old', 'cs401', 'ABSENT', 'lecture', '2026-09-15'),
      ],
    });

    const report = buildAttendanceReport(
      state,
      { ...DEFAULT_REPORT_FILTERS, semesterId: 'sem-sep' },
      { todayISO: '2026-09-22', generatedAt: new Date(stamp) },
    );

    // Test A & E: strictly 14 Sep through 20 Sep (excludes 10 Sep, 13 Sep, and 21 Sep; includes 14 & 20)
    expect(report.sessions.map((s) => s.date)).toEqual([
      '2026-09-14',
      '2026-09-15',
      '2026-09-16',
      '2026-09-20',
    ]);
    // Test D: Old semester subject/records do not appear
    expect(report.attendance.subjects.map((s) => s.subjectId)).toEqual(['cs501']);

    // Test C: Theory (14 & 16 Present = 2/2 = 100%) and Practical (15 Absent, 20 Present = 1/2 = 50%); Overall 3/4 = 75%
    expect(report.attendance.theory.presentCount).toBe(2);
    expect(report.attendance.theory.totalEligibleSessions).toBe(2);
    expect(report.attendance.theory.percentage).toBe(100);
    expect(report.attendance.practical.presentCount).toBe(1);
    expect(report.attendance.practical.absentCount).toBe(1);
    expect(report.attendance.practical.totalEligibleSessions).toBe(2);
    expect(report.attendance.practical.percentage).toBe(50);
    expect(report.attendance.overall.percentage).toBe(75);

    const html = buildAttendanceReportHtml(report);
    expect(html).not.toContain('10 Sept 2026');
    expect(html).not.toContain('13 Sept 2026');
    expect(html).not.toContain('21 Sept 2026');
    expect(html).not.toContain('Old Semester Subject');
    expect(html).toContain('14 Sept 2026');
    expect(html).toContain('20 Sept 2026');
    expect(html).toContain('75.00%');
    expect(html).not.toContain('@bottom-right');
    expect(html).not.toContain('bottom: -11mm');
  });

  it('recovers active report data when selected semesterId was deleted or semesters metadata is missing', () => {
    const deletedSemState = makeState({
      semesters: [
        { ...makeSemester('sem-del', 'Deleted Sem', '2025'), deletedAt: stamp, isActive: true },
        makeSemester('sem-4', 'Semester 4 · 2025-26', '2025'),
      ],
    });
    const fallbackToActive = buildAttendanceReport(
      deletedSemState,
      { ...DEFAULT_REPORT_FILTERS, semesterId: 'sem-del' },
      { todayISO: '2026-09-22', generatedAt: new Date(stamp) },
    );
    expect(fallbackToActive.attendance.subjects.map((s) => s.subjectId)).toEqual(['cs401']);
    expect(fallbackToActive.attendance.overall.presentCount).toBe(1);

    const noSemesterMetadata = makeState({ semesters: [] });
    const implicitReport = buildAttendanceReport(
      noSemesterMetadata,
      { ...DEFAULT_REPORT_FILTERS, semesterId: 'ALL' },
      { todayISO: '2026-09-22', generatedAt: new Date(stamp) },
    );
    expect(implicitReport.attendance.subjects.length).toBe(2);
    expect(implicitReport.attendance.overall.presentCount).toBe(2);
  });

  it('displays 13 Cancelled sessions with real subject names (never Scheduled Session / Not Marked) even when subject/record semesterIds differ', () => {
    const sem4: Semester = {
      id: 'sem-4',
      name: 'Semester 4',
      startDate: '2026-12-14',
      endDate: '2027-04-30',
      isActive: true,
      createdAt: stamp,
      updatedAt: stamp,
    };
    const subOpen = makeSubject('sub-open', 'sem-legacy', 'OPEN ELECTIVE');
    subOpen.code = 'OPEN E';
    const sub207 = makeSubject('sub-207', 'sem-legacy', 'Design Analysis and Algorithm');
    sub207.code = '25CAMJ207';

    // 13 scheduled sessions across 2026-12-14 (Mon: 4), 2026-12-15 (Tue: 4), 2026-12-16 (Wed: 5)
    const slots = [
      // Monday (4)
      { id: 'slot-m1', semesterId: 'sem-4', subjectId: sub207.id, dayOfWeek: 1 as const, startTime: '09:00', endTime: '10:50', room: 'Lab (AT-0)', division: 'P', batch: '4P1', slotType: 'lab' as const, isVerified: true, createdAt: stamp, updatedAt: stamp },
      { id: 'slot-m2', semesterId: 'sem-4', subjectId: subOpen.id, dayOfWeek: 1 as const, startTime: '11:00', endTime: '12:50', room: 'Lab (AF-6)', division: 'P', batch: '4P1', slotType: 'lab' as const, isVerified: true, createdAt: stamp, updatedAt: stamp },
      { id: 'slot-m3', semesterId: 'sem-4', subjectId: subOpen.id, dayOfWeek: 1 as const, startTime: '13:20', endTime: '14:15', division: 'P', slotType: 'lecture' as const, isVerified: true, createdAt: stamp, updatedAt: stamp },
      { id: 'slot-m4', semesterId: 'sem-4', subjectId: sub207.id, dayOfWeek: 1 as const, startTime: '14:15', endTime: '15:00', division: 'P', slotType: 'lecture' as const, isVerified: true, createdAt: stamp, updatedAt: stamp },
      // Tuesday (4)
      { id: 'slot-t1', semesterId: 'sem-4', subjectId: sub207.id, dayOfWeek: 2 as const, startTime: '09:00', endTime: '10:50', room: 'Lab (AT-1)', division: 'P', batch: '4P1', slotType: 'lab' as const, isVerified: true, createdAt: stamp, updatedAt: stamp },
      { id: 'slot-t2', semesterId: 'sem-4', subjectId: subOpen.id, dayOfWeek: 2 as const, startTime: '11:00', endTime: '12:50', room: 'Lab (AT-3)', division: 'P', batch: '4P1', slotType: 'lab' as const, isVerified: true, createdAt: stamp, updatedAt: stamp },
      { id: 'slot-t3', semesterId: 'sem-4', subjectId: subOpen.id, dayOfWeek: 2 as const, startTime: '13:20', endTime: '14:15', division: 'P', slotType: 'lecture' as const, isVerified: true, createdAt: stamp, updatedAt: stamp },
      { id: 'slot-t4', semesterId: 'sem-4', subjectId: sub207.id, dayOfWeek: 2 as const, startTime: '14:15', endTime: '15:00', division: 'P', slotType: 'lecture' as const, isVerified: true, createdAt: stamp, updatedAt: stamp },
      // Wednesday (5)
      { id: 'slot-w1', semesterId: 'sem-4', subjectId: subOpen.id, dayOfWeek: 3 as const, startTime: '09:00', endTime: '10:00', division: 'P', slotType: 'lecture' as const, isVerified: true, createdAt: stamp, updatedAt: stamp },
      { id: 'slot-w2', semesterId: 'sem-4', subjectId: sub207.id, dayOfWeek: 3 as const, startTime: '10:00', endTime: '10:50', division: 'P', slotType: 'lecture' as const, isVerified: true, createdAt: stamp, updatedAt: stamp },
      { id: 'slot-w3', semesterId: 'sem-4', subjectId: subOpen.id, dayOfWeek: 3 as const, startTime: '11:00', endTime: '12:00', division: 'P', slotType: 'lecture' as const, isVerified: true, createdAt: stamp, updatedAt: stamp },
      { id: 'slot-w4', semesterId: 'sem-4', subjectId: sub207.id, dayOfWeek: 3 as const, startTime: '12:00', endTime: '12:50', division: 'P', slotType: 'lecture' as const, isVerified: true, createdAt: stamp, updatedAt: stamp },
      { id: 'slot-w5', semesterId: 'sem-4', subjectId: subOpen.id, dayOfWeek: 3 as const, startTime: '13:20', endTime: '15:00', room: 'Lab (AT-10)', division: 'P', batch: '4P1', slotType: 'lab' as const, isVerified: true, createdAt: stamp, updatedAt: stamp },
    ];

    const dateBySlot = (id: string) =>
      id.startsWith('slot-m') ? '2026-12-14' : id.startsWith('slot-t') ? '2026-12-15' : '2026-12-16';

    const records = slots.map((slot, idx) => ({
      id: `${dateBySlot(slot.id)}__${slot.id}`,
      // Deliberately simulate stale record semesterId while slot belongs to sem-4,
      // plus legacy 'NO_CLASS' / 'cancelled' status representations on two records.
      semesterId: idx % 2 === 0 ? 'sem-4' : 'sem-legacy',
      subjectId: slot.subjectId,
      slotId: slot.id,
      date: dateBySlot(slot.id),
      status: (idx === 0 ? 'NO_CLASS' : idx === 1 ? 'cancelled' : 'CANCELLED') as AttendanceRecord['status'],
      slotType: slot.slotType,
      markedAt: stamp,
      updatedAt: stamp,
    }));

    const state = makeState({
      profile: {
        id: 'profile',
        studentName: 'Vishvam Modi',
        collegeName: '',
        department: 'CE',
        semester: 'Semester 4',
        division: 'P',
        batch: '4P1',
        academicYear: '2026-27',
        defaultTargetPercentage: 55,
        onboardingCompleted: true,
        createdAt: stamp,
        updatedAt: stamp,
      },
      semesters: [sem4],
      subjects: [subOpen, sub207],
      slots,
      attendanceRecords: records,
    });

    const report = buildAttendanceReport(
      state,
      { ...DEFAULT_REPORT_FILTERS, semesterId: 'sem-4', startDate: '2026-12-14', endDate: '2026-12-16' },
      { todayISO: '2026-12-16', generatedAt: new Date(stamp) },
    );

    expect(report.totalScheduledClasses).toBe(13);
    expect(report.attendance.overall.presentCount).toBe(0);
    expect(report.attendance.overall.absentCount).toBe(0);
    expect(report.attendance.overall.cancelledCount).toBe(13);
    expect(report.attendance.overall.pendingCount).toBe(0);
    expect(report.attendance.overall.totalEligibleSessions).toBe(0);
    expect(report.attendance.overall.hasEligibleSessions).toBe(false);
    expect(report.subjectNoticeSummaries).toHaveLength(0);
    expect(report.cancelledEntries).toHaveLength(13);
    expect(report.sessions.every((s) => s.status === 'CANCELLED')).toBe(true);
    expect(report.sessions.some((s) => s.subjectName === 'Scheduled Session')).toBe(false);

    const html = buildAttendanceReportHtml(report);
    expect(html).not.toContain('Scheduled Session');
    expect(html).not.toContain('<span class="status-pill st-muted">Not Marked</span>');
    expect(html).toContain('OPEN ELECTIVE');
    expect(html).toContain('Design Analysis and Algorithm');
    expect(html).toContain('Cancelled');
    expect(html).toContain('No Conducted Data');
  });

  it('handles mixed Present/Absent/Cancelled/Not Marked statuses accurately in PDF reports', () => {
    const sem4 = makeSemester('sem-4', 'Semester 4', '2026');
    sem4.startDate = '2026-12-14';
    sem4.endDate = '2027-04-30';
    const sub = makeSubject('sub-1', 'sem-4', 'Operating Systems');
    sub.code = '25CAMJ210';

    const slots = [
      { id: 's1', semesterId: 'sem-4', subjectId: sub.id, dayOfWeek: 1 as const, startTime: '09:00', endTime: '10:00', division: 'A', slotType: 'lecture' as const, isVerified: true, createdAt: stamp, updatedAt: stamp },
      { id: 's2', semesterId: 'sem-4', subjectId: sub.id, dayOfWeek: 1 as const, startTime: '10:00', endTime: '11:00', division: 'A', slotType: 'lecture' as const, isVerified: true, createdAt: stamp, updatedAt: stamp },
      { id: 's3', semesterId: 'sem-4', subjectId: sub.id, dayOfWeek: 1 as const, startTime: '11:00', endTime: '12:00', division: 'A', slotType: 'lecture' as const, isVerified: true, createdAt: stamp, updatedAt: stamp },
      { id: 's4', semesterId: 'sem-4', subjectId: sub.id, dayOfWeek: 1 as const, startTime: '12:00', endTime: '13:00', division: 'A', slotType: 'lecture' as const, isVerified: true, createdAt: stamp, updatedAt: stamp },
      { id: 's5', semesterId: 'sem-4', subjectId: sub.id, dayOfWeek: 2 as const, startTime: '09:00', endTime: '10:00', division: 'A', slotType: 'lecture' as const, isVerified: true, createdAt: stamp, updatedAt: stamp },
      { id: 's6', semesterId: 'sem-4', subjectId: sub.id, dayOfWeek: 2 as const, startTime: '10:00', endTime: '11:00', division: 'A', slotType: 'lecture' as const, isVerified: true, createdAt: stamp, updatedAt: stamp },
      { id: 's7', semesterId: 'sem-4', subjectId: sub.id, dayOfWeek: 2 as const, startTime: '11:00', endTime: '12:00', division: 'A', slotType: 'lecture' as const, isVerified: true, createdAt: stamp, updatedAt: stamp },
      { id: 's8', semesterId: 'sem-4', subjectId: sub.id, dayOfWeek: 2 as const, startTime: '12:00', endTime: '13:00', division: 'A', slotType: 'lecture' as const, isVerified: true, createdAt: stamp, updatedAt: stamp },
    ];

    const records: AttendanceRecord[] = [
      { id: 'r1', semesterId: 'sem-4', subjectId: sub.id, slotId: 's1', date: '2026-12-14', status: 'PRESENT', slotType: 'lecture', markedAt: stamp, updatedAt: stamp },
      { id: 'r2', semesterId: 'sem-4', subjectId: sub.id, slotId: 's2', date: '2026-12-14', status: 'PRESENT', slotType: 'lecture', markedAt: stamp, updatedAt: stamp },
      { id: 'r3', semesterId: 'sem-4', subjectId: sub.id, slotId: 's3', date: '2026-12-14', status: 'ABSENT', slotType: 'lecture', markedAt: stamp, updatedAt: stamp },
      { id: 'r4', semesterId: 'sem-4', subjectId: sub.id, dayOfWeek: undefined, slotId: 's4', date: '2026-12-14', status: 'CANCELLED', slotType: 'lecture', markedAt: stamp, updatedAt: stamp } as AttendanceRecord,
      { id: 'r5', semesterId: 'sem-4', subjectId: sub.id, slotId: 's5', date: '2026-12-15', status: 'CANCELLED', slotType: 'lecture', markedAt: stamp, updatedAt: stamp },
      { id: 'r6', semesterId: 'sem-4', subjectId: sub.id, slotId: 's6', date: '2026-12-15', status: 'CANCELLED', slotType: 'lecture', markedAt: stamp, updatedAt: stamp },
      // s7 and s8 on 2026-12-15 have no record => genuinely Not Marked (2)
    ];

    const state = makeState({
      semesters: [sem4],
      subjects: [sub],
      slots,
      attendanceRecords: records,
    });

    const report = buildAttendanceReport(
      state,
      { ...DEFAULT_REPORT_FILTERS, semesterId: 'sem-4', startDate: '2026-12-14', endDate: '2026-12-15' },
      { todayISO: '2026-12-15', generatedAt: new Date(stamp) },
    );

    expect(report.attendance.overall.presentCount).toBe(2);
    expect(report.attendance.overall.absentCount).toBe(1);
    expect(report.attendance.overall.cancelledCount).toBe(3);
    expect(report.attendance.overall.pendingCount).toBe(2);
    expect(report.attendance.overall.totalEligibleSessions).toBe(3);
    expect(report.attendance.overall.percentage).toBe(66.67);
    expect(report.subjectNoticeSummaries[0]?.unmarkedCount).toBe(2);
  });
});
