import Papa from 'papaparse';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { AttendanceRecord, StudentProfile, Subject, TimetableSlot } from '@/types';

import {
  REPORT_CSV_HEADERS,
  exportOrShareReportFile,
  generateReportCsv,
  generateReportPdfBlob,
  generateReportPdfBytes,
  generateReportPdfDocument,
} from './reportExportService';
import {
  buildAttendanceReportPayload,
  buildReportFilename,
  getMonthBoundsISO,
  getWeekBoundsISO,
  resolveReportPeriod,
} from './reportService';

const PROFILE: StudentProfile = {
  id: 'student-1',
  studentName: 'Aarav Mehta',
  collegeName: 'NIT Campus',
  department: 'Computer Engineering',
  semester: 'Semester 5',
  division: 'A',
  batch: 'B1',
  academicYear: '2026-27',
  defaultTargetPercentage: 75,
  onboardingCompleted: true,
  createdAt: '2026-08-01T00:00:00.000Z',
  updatedAt: '2026-08-01T00:00:00.000Z',
};

const SUBJECTS: Subject[] = [
  {
    id: 'sub-cs301',
    semesterId: 'sem-1',
    code: 'CS301',
    name: 'Operating Systems',
    targetPercentage: 75,
    color: '#102442',
    createdAt: '2026-08-01T00:00:00.000Z',
    updatedAt: '2026-08-01T00:00:00.000Z',
  },
  {
    id: 'sub-cs302',
    semesterId: 'sem-1',
    code: 'CS302',
    name: 'Database Systems',
    targetPercentage: 75,
    color: '#ffb900',
    createdAt: '2026-08-01T00:00:00.000Z',
    updatedAt: '2026-08-01T00:00:00.000Z',
  },
];

const SLOTS: TimetableSlot[] = [
  {
    id: 'slot-mon-os',
    semesterId: 'sem-1',
    subjectId: 'sub-cs301',
    dayOfWeek: 1, // Monday
    startTime: '09:00',
    endTime: '10:00',
    slotType: 'lecture',
    division: 'A',
    room: 'LH-101',
    createdAt: '2026-08-01T00:00:00.000Z',
    updatedAt: '2026-08-01T00:00:00.000Z',
  },
  {
    id: 'slot-wed-os-lab',
    semesterId: 'sem-1',
    subjectId: 'sub-cs301',
    dayOfWeek: 3, // Wednesday
    startTime: '14:00',
    endTime: '16:00',
    slotType: 'lab',
    division: 'A',
    batch: 'B1',
    room: 'Lab-2',
    createdAt: '2026-08-01T00:00:00.000Z',
    updatedAt: '2026-08-01T00:00:00.000Z',
  },
  {
    id: 'slot-tue-dbms',
    semesterId: 'sem-1',
    subjectId: 'sub-cs302',
    dayOfWeek: 2, // Tuesday
    startTime: '10:15',
    endTime: '11:15',
    slotType: 'lecture',
    division: 'A',
    room: 'LH-102',
    createdAt: '2026-08-01T00:00:00.000Z',
    updatedAt: '2026-08-01T00:00:00.000Z',
  },
];

const RECORDS: AttendanceRecord[] = [
  {
    id: 'rec-1',
    semesterId: 'sem-1',
    subjectId: 'sub-cs301',
    subjectCode: 'CS301',
    subjectName: 'Operating Systems',
    slotId: 'slot-mon-os',
    slotType: 'lecture',
    date: '2026-12-07', // Monday (week 2026-12-07..13)
    status: 'PRESENT',
    markedAt: '2026-12-07T09:05:00.000Z',
    updatedAt: '2026-12-07T09:05:00.000Z',
  },
  {
    id: 'rec-2',
    semesterId: 'sem-1',
    subjectId: 'sub-cs301',
    subjectCode: 'CS301',
    subjectName: 'Operating Systems',
    slotId: 'slot-wed-os-lab',
    slotType: 'lab',
    date: '2026-12-09', // Wednesday
    status: 'ABSENT',
    markedAt: '2026-12-09T14:05:00.000Z',
    updatedAt: '2026-12-09T14:05:00.000Z',
  },
  {
    id: 'rec-3',
    semesterId: 'sem-1',
    subjectId: 'sub-cs302',
    subjectCode: 'CS302',
    subjectName: 'Database Systems',
    slotId: 'slot-tue-dbms',
    slotType: 'lecture',
    date: '2026-12-08', // Tuesday
    status: 'CANCELLED',
    markedAt: '2026-12-08T10:15:00.000Z',
    updatedAt: '2026-12-08T10:15:00.000Z',
  },
  {
    id: 'rec-4',
    semesterId: 'sem-1',
    subjectId: 'sub-cs302',
    subjectCode: 'CS302',
    subjectName: 'Database Systems',
    slotId: 'slot-tue-dbms',
    slotType: 'lecture',
    date: '2026-11-24', // Prior month
    status: 'PRESENT',
    markedAt: '2026-11-24T10:15:00.000Z',
    updatedAt: '2026-11-24T10:15:00.000Z',
  },
  {
    id: 'rec-5',
    semesterId: 'sem-1',
    subjectId: 'sub-cs301',
    subjectCode: 'CS301',
    subjectName: 'Operating Systems',
    slotId: 'slot-mon-os',
    slotType: 'lecture',
    date: '2026-11-30', // Week 2026-11-30..2026-12-06
    status: 'PRESENT',
    markedAt: '2026-11-30T09:05:00.000Z',
    updatedAt: '2026-11-30T09:05:00.000Z',
  },
];

describe('reportService & reportExportService', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('resolves accurate date boundaries for daily, weekly, monthly (including leap year), and custom ranges', () => {
    expect(getWeekBoundsISO('2026-12-06')).toEqual({
      startDate: '2026-11-30',
      endDate: '2026-12-06',
    });
    expect(getWeekBoundsISO('2026-12-09')).toEqual({
      startDate: '2026-12-07',
      endDate: '2026-12-13',
    });
    expect(getMonthBoundsISO('2028-02')).toMatchObject({
      startDate: '2028-02-01',
      endDate: '2028-02-29',
    });

    const daily = resolveReportPeriod(
      { reportType: 'daily', anchorDateISO: '2026-12-07' },
      '2026-12-09',
    );
    expect(daily.startDate).toBe('2026-12-07');
    expect(daily.endDate).toBe('2026-12-07');

    const invalidCustom = resolveReportPeriod(
      { reportType: 'custom', startDate: '2026-12-15', endDate: '2026-12-01' },
      '2026-12-09',
    );
    expect(invalidCustom.isValidDateRange).toBe(false);
    expect(invalidCustom.validationError).toBeTruthy();
  });

  it('calculates accurate attendance across all 7 report types without counting cancelled/pending', () => {
    // Daily report for 2026-12-07: 1 Present (CS301)
    const daily = buildAttendanceReportPayload({
      config: { reportType: 'daily', anchorDateISO: '2026-12-07' },
      profile: PROFILE,
      subjects: SUBJECTS,
      slots: SLOTS,
      attendanceRecords: RECORDS,
      todayISO: '2026-12-09',
    });
    expect(daily.activeMetrics.presentCount).toBe(1);
    expect(daily.activeMetrics.absentCount).toBe(0);
    expect(daily.activeMetrics.percentage).toBe(100);

    // Weekly report for 2026-12-07..2026-12-13: 1 Present, 1 Absent, 1 Cancelled -> 50%
    const weekly = buildAttendanceReportPayload({
      config: { reportType: 'weekly', anchorDateISO: '2026-12-09' },
      profile: PROFILE,
      subjects: SUBJECTS,
      slots: SLOTS,
      attendanceRecords: RECORDS,
      todayISO: '2026-12-09',
    });
    expect(weekly.activeMetrics.presentCount).toBe(1);
    expect(weekly.activeMetrics.absentCount).toBe(1);
    expect(weekly.activeMetrics.cancelledCount).toBe(1);
    expect(weekly.activeMetrics.totalEligibleSessions).toBe(2);
    expect(weekly.activeMetrics.percentage).toBe(50);

    // Monthly report for 2026-11: Nov 24 Present + Nov 30 Present -> 2 Present (100%) + Nov pending slots
    const monthly = buildAttendanceReportPayload({
      config: { reportType: 'monthly', monthISO: '2026-11' },
      profile: PROFILE,
      subjects: SUBJECTS,
      slots: SLOTS,
      attendanceRecords: RECORDS,
      todayISO: '2026-12-09',
    });
    expect(monthly.activeMetrics.presentCount).toBe(2);
    expect(monthly.activeMetrics.absentCount).toBe(0);
    expect(monthly.activeMetrics.percentage).toBe(100);

    // Subject-wise report for CS301 across All Term: Nov 30 P, Dec 7 P, Dec 9 A -> 2/3 = 66.67%
    const subjectReport = buildAttendanceReportPayload({
      config: { reportType: 'subject', subjectId: 'sub-cs301', rangePreset: 'all' },
      profile: PROFILE,
      subjects: SUBJECTS,
      slots: SLOTS,
      attendanceRecords: RECORDS,
      semesterStartDate: '2026-11-24',
      todayISO: '2026-12-09',
    });
    expect(subjectReport.subjects).toHaveLength(1);
    expect(subjectReport.activeMetrics.presentCount).toBe(2);
    expect(subjectReport.activeMetrics.absentCount).toBe(1);
    expect(subjectReport.activeMetrics.percentage).toBe(66.67);

    // Theory report across All Term: Nov 24 P, Nov 30 P, Dec 7 P, Dec 8 Cancelled -> 3/3 = 100%
    const theoryReport = buildAttendanceReportPayload({
      config: { reportType: 'theory', rangePreset: 'all' },
      profile: PROFILE,
      subjects: SUBJECTS,
      slots: SLOTS,
      attendanceRecords: RECORDS,
      semesterStartDate: '2026-11-24',
      todayISO: '2026-12-09',
    });
    expect(theoryReport.activeMetrics.presentCount).toBe(3);
    expect(theoryReport.activeMetrics.absentCount).toBe(0);
    expect(theoryReport.activeMetrics.cancelledCount).toBe(1);
    expect(theoryReport.activeMetrics.percentage).toBe(100);

    // Practical report across All Term: Dec 9 A -> 0/1 = 0%
    const practicalReport = buildAttendanceReportPayload({
      config: { reportType: 'practical', rangePreset: 'all' },
      profile: PROFILE,
      subjects: SUBJECTS,
      slots: SLOTS,
      attendanceRecords: RECORDS,
      semesterStartDate: '2026-11-24',
      todayISO: '2026-12-09',
    });
    expect(practicalReport.activeMetrics.presentCount).toBe(0);
    expect(practicalReport.activeMetrics.absentCount).toBe(1);
    expect(practicalReport.activeMetrics.percentage).toBe(0);

    // Custom inverted range safely returns 0 sessions without NaN
    const invalidCustomReport = buildAttendanceReportPayload({
      config: { reportType: 'custom', startDate: '2026-12-10', endDate: '2026-12-01' },
      profile: PROFILE,
      subjects: SUBJECTS,
      slots: SLOTS,
      attendanceRecords: RECORDS,
      todayISO: '2026-12-09',
    });
    expect(invalidCustomReport.activeMetrics.totalEligibleSessions).toBe(0);
    expect(invalidCustomReport.activeMetrics.percentage).toBe(0);
  });

  it('generates valid CSV via PapaParse with student info, subject counts, percentages, and report date', () => {
    const report = buildAttendanceReportPayload({
      config: { reportType: 'weekly', anchorDateISO: '2026-12-09' },
      profile: PROFILE,
      subjects: SUBJECTS,
      slots: SLOTS,
      attendanceRecords: RECORDS,
      semesterStartDate: '2026-12-07',
      todayISO: '2026-12-09',
    });

    const csv = generateReportCsv(report);
    const cleaned = csv.replace(/^\uFEFF/, '');
    const parsed = Papa.parse<Record<string, string>>(cleaned, {
      header: true,
      skipEmptyLines: true,
    });

    expect(parsed.errors).toEqual([]);
    expect(parsed.meta.fields).toEqual([...REPORT_CSV_HEADERS]);
    expect(parsed.data).toHaveLength(3); // CS301, CS302, OVERALL

    const cs301 = parsed.data.find((row) => row['Subject Code'] === 'CS301');
    expect(cs301).toBeDefined();
    expect(cs301?.['Student Name']).toBe('Aarav Mehta');
    expect(cs301?.College).toBe('NIT Campus');
    expect(cs301?.['Report Date']).toBe('2026-12-09');
    expect(cs301?.Present).toBe('1');
    expect(cs301?.Absent).toBe('1');
    expect(cs301?.['Attendance %']).toBe('50.00');

    const cs302 = parsed.data.find((row) => row['Subject Code'] === 'CS302');
    expect(cs302?.Cancelled).toBe('1');
    expect(cs302?.['Total Eligible']).toBe('0');
    expect(cs302?.['Attendance %']).toBe('0.00');

    const overall = parsed.data.find((row) => row['Subject Code'] === 'OVERALL');
    expect(overall?.Present).toBe('1');
    expect(overall?.Absent).toBe('1');
    expect(overall?.Cancelled).toBe('1');
    expect(overall?.['Attendance %']).toBe('50.00');
  });

  it('generates valid multi-page jsPDF documents containing student, subject, percentage, and date content', () => {
    const manySubjects: Subject[] = Array.from({ length: 24 }, (_, idx) => ({
      id: `sub-${idx + 1}`,
      semesterId: 'sem-1',
      code: `CS3${String(idx + 1).padStart(2, '0')}`,
      name: `Computer Science Subject ${idx + 1}`,
      targetPercentage: 75,
      color: '#102442',
      createdAt: '2026-08-01T00:00:00.000Z',
      updatedAt: '2026-08-01T00:00:00.000Z',
    }));

    const report = buildAttendanceReportPayload({
      config: { reportType: 'monthly', monthISO: '2026-12' },
      profile: PROFILE,
      subjects: manySubjects,
      slots: SLOTS,
      attendanceRecords: RECORDS,
      todayISO: '2026-12-09',
    });

    const doc = generateReportPdfDocument(report);
    expect(doc.getNumberOfPages()).toBeGreaterThanOrEqual(2);

    const bytes = generateReportPdfBytes(report);
    const decoded = new TextDecoder('latin1').decode(bytes);
    expect(decoded.startsWith('%PDF-1.')).toBe(true);
    expect(decoded).toContain('Aarav Mehta');
    expect(decoded).toContain('NIT Campus');
    expect(decoded).toContain('CS301');
    expect(decoded).toContain('2026-12-09');
    expect(decoded).toContain('50.0%');

    const blob = generateReportPdfBlob(report);
    expect(blob.type).toBe('application/pdf');
    expect(blob.size).toBe(bytes.byteLength);
  });

  it('builds descriptive filenames and handles Android Web Share & offline fallback download', async () => {
    const report = buildAttendanceReportPayload({
      config: { reportType: 'weekly', anchorDateISO: '2026-12-09' },
      profile: PROFILE,
      subjects: SUBJECTS,
      slots: SLOTS,
      attendanceRecords: RECORDS,
      todayISO: '2026-12-09',
    });

    expect(buildReportFilename(report, 'pdf')).toBe(
      'attendanceos-weekly-report-2026-12-07-to-2026-12-13-semester-5.pdf',
    );
    expect(buildReportFilename(report, 'csv')).toBe(
      'attendanceos-weekly-report-2026-12-07-to-2026-12-13-semester-5.csv',
    );

    const createObjectURL = vi.fn(() => 'blob:mock-url');
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', { createObjectURL, revokeObjectURL });

    const fakeLink = {
      href: '',
      download: '',
      rel: '',
      style: { display: '' },
      click: vi.fn(),
    } as unknown as HTMLAnchorElement;
    const createElement = vi.fn(() => fakeLink);
    const appendChild = vi.fn();
    const removeChild = vi.fn();
    vi.stubGlobal('document', {
      createElement,
      body: { appendChild, removeChild },
    });

    // Fallback offline download when Web Share is disabled/unrequested
    const downloadResult = await exportOrShareReportFile({
      report,
      format: 'csv',
      preferShare: false,
    });
    expect(downloadResult.outcome).toBe('downloaded');
    expect(fakeLink.download).toBe(
      'attendanceos-weekly-report-2026-12-07-to-2026-12-13-semester-5.csv',
    );
    expect(fakeLink.click).toHaveBeenCalledTimes(1);

    // Native share sheet flow when supported (e.g. Android Chrome PWA)
    const shareSpy = vi.fn(async () => undefined);
    const canShareSpy = vi.fn(() => true);
    vi.stubGlobal('navigator', { share: shareSpy, canShare: canShareSpy });

    const shareResult = await exportOrShareReportFile({
      report,
      format: 'pdf',
      preferShare: true,
    });
    expect(shareResult.outcome).toBe('shared');
    expect(shareSpy).toHaveBeenCalledTimes(1);
  });
});
