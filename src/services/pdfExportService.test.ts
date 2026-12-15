import * as LegacyFileSystem from 'expo-file-system/legacy';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  buildSemesterReportFilename,
  cleanupTemporaryPdfFiles,
  generateShareablePdfFile,
  previewPdfDocument,
  resolveSharedReportPdf,
  savePdfDocumentToDevice,
  sharePdfDocument,
} from '@/services/pdfExportService';
import type { AppPersistedState, Semester } from '@/types/domain';

const mockCanPreview = vi.fn(async () => true);
const mockPreview = vi.fn(async () => undefined);

vi.mock('react-native', () => ({
  Platform: { OS: 'android' },
}));

vi.mock('expo-file-system', () => ({
  File: class MockFile {
    canPreview = mockCanPreview;
    preview = mockPreview;
  },
}));

vi.mock('expo-print', () => ({
  printToFileAsync: vi.fn(async () => ({
    uri: 'file:///outside-scope/Print/printed-temp.pdf',
    base64: 'JVBERi0xLjQgdGVzdA==',
  })),
  printAsync: vi.fn(async () => undefined),
}));

vi.mock('expo-sharing', () => ({
  isAvailableAsync: vi.fn(async () => true),
  shareAsync: vi.fn(async () => undefined),
}));

vi.mock('expo-file-system/legacy', () => ({
  cacheDirectory: 'file:///cache/',
  EncodingType: { Base64: 'base64' },
  readDirectoryAsync: vi.fn(async () => [
    'AttendanceOS_Semester_3_Attendance_Report.pdf',
    'other-user-file.txt',
  ]),
  getInfoAsync: vi.fn(async (uri: string) => ({
    exists: uri.includes('printed-temp') || uri.includes('AttendanceOS_Semester_4'),
    size: 2048,
  })),
  makeDirectoryAsync: vi.fn(async () => undefined),
  deleteAsync: vi.fn(async () => undefined),
  writeAsStringAsync: vi.fn(async () => undefined),
  readAsStringAsync: vi.fn(async () => 'JVBERi0xLjQgdGVzdA=='),
  copyAsync: vi.fn(async () => undefined),
  StorageAccessFramework: {
    requestDirectoryPermissionsAsync: vi.fn(async () => ({
      granted: true,
      directoryUri: 'content://com.android.externalstorage.documents/tree/Download',
    })),
    createFileAsync: vi.fn(async () => 'content://dest/AttendanceOS_Semester_4_Attendance_Report.pdf'),
    writeAsStringAsync: vi.fn(async () => undefined),
  },
}));

describe('pdfExportService Android & Web export flows', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (Platform as { OS: string }).OS = 'android';
  });

  it('formats meaningful AttendanceOS semester filenames', () => {
    expect(buildSemesterReportFilename('Semester 4 • 2026-27')).toBe(
      'AttendanceOS_Semester_4_2026_27_Attendance_Report.pdf',
    );
    expect(buildSemesterReportFilename(null)).toBe(
      'AttendanceOS_All_Semesters_Attendance_Report.pdf',
    );
  });

  it('generates, cleans stale temp cache, previews, saves, and shares an A4 PDF file natively on Android offline', async () => {
    const html = '<html><body><h1>ATTENDANCE REPORT</h1></body></html>';
    const filename = buildSemesterReportFilename('Semester 4');
    const generated = await generateShareablePdfFile(html, filename);
    expect(generated.filename).toBe('AttendanceOS_Semester_4_Attendance_Report.pdf');
    expect(generated.uri).toMatch(
      /^file:\/\/\/cache\/attendanceos-pdf-[^/]+\/AttendanceOS_Semester_4_Attendance_Report\.pdf$/,
    );
    expect(Print.printToFileAsync).toHaveBeenCalledWith({
      html,
      width: 595,
      height: 842,
      base64: true,
    });
    expect(LegacyFileSystem.writeAsStringAsync).toHaveBeenCalledWith(
      generated.uri,
      'JVBERi0xLjQgdGVzdA==',
      expect.objectContaining({ encoding: 'base64' }),
    );
    expect(LegacyFileSystem.deleteAsync).toHaveBeenCalledWith(
      'file:///cache/AttendanceOS_Semester_3_Attendance_Report.pdf',
      { idempotent: true },
    );

    await cleanupTemporaryPdfFiles(generated.uri);
    expect(LegacyFileSystem.deleteAsync).not.toHaveBeenCalledWith(
      'file:///cache/other-user-file.txt',
      expect.anything(),
    );

    const previewMsg = await previewPdfDocument({
      uri: generated.uri,
      html,
      filename: generated.filename,
      base64: generated.base64,
    });
    expect(mockCanPreview).toHaveBeenCalledWith({ mimeType: 'application/pdf' });
    expect(mockPreview).toHaveBeenCalledWith({
      mimeType: 'application/pdf',
      title: 'AttendanceOS_Semester_4_Attendance_Report.pdf',
    });
    expect(previewMsg).toContain('Opened PDF preview');

    // If the cached preview file vanished, previewPdfDocument regenerates from HTML before previewing.
    vi.mocked(LegacyFileSystem.getInfoAsync).mockResolvedValueOnce({
      exists: false,
      isDirectory: false,
      uri: generated.uri,
    } as never);
    const regeneratedPreviewMsg = await previewPdfDocument({
      uri: generated.uri,
      html,
      filename: generated.filename,
      base64: generated.base64,
    });
    expect(regeneratedPreviewMsg).toContain('Opened PDF preview');
    expect(Print.printToFileAsync).toHaveBeenCalledTimes(2);

    const saveResult = await savePdfDocumentToDevice({
      uri: generated.uri,
      html,
      filename: generated.filename,
      base64: generated.base64,
    });
    expect(LegacyFileSystem.StorageAccessFramework.createFileAsync).toHaveBeenCalledWith(
      'content://com.android.externalstorage.documents/tree/Download',
      'AttendanceOS_Semester_4_Attendance_Report',
      'application/pdf',
    );
    expect(saveResult.message).toContain('Saved AttendanceOS_Semester_4_Attendance_Report.pdf');

    const shared = await sharePdfDocument({
      uri: generated.uri,
      html,
      filename: generated.filename,
      base64: generated.base64,
    });
    expect(Sharing.shareAsync).toHaveBeenCalledWith(
      generated.uri,
      expect.objectContaining({ mimeType: 'application/pdf' }),
    );
    expect(shared.message).toContain('AttendanceOS_Semester_4_Attendance_Report.pdf');
  });

  it('handles Web PDF generation and Save as PDF print dialog without calling native file APIs', async () => {
    (Platform as { OS: string }).OS = 'web';
    const html = '<html><body><h1>ATTENDANCE REPORT</h1></body></html>';
    const filename = buildSemesterReportFilename('Semester 4');
    const generated = await generateShareablePdfFile(html, filename);
    expect(generated.filename).toBe('AttendanceOS_Semester_4_Attendance_Report.pdf');
    expect(generated.uri).toBe('');
    expect(Print.printToFileAsync).not.toHaveBeenCalled();

    const shared = await sharePdfDocument({
      uri: generated.uri,
      html,
      filename: generated.filename,
    });
    expect(Print.printAsync).toHaveBeenCalledWith({ html });
    expect(shared.message).toContain('Save as PDF');
  });

  it('Test B & F: preview and share produce the identical finalized PDF and invalidate stale cache on data/settings change', async () => {
    const sem: Semester = {
      id: 'sem-sep',
      name: 'Semester 5',
      startDate: '2026-09-14',
      endDate: '2026-12-31',
      isActive: true,
      createdAt: '2026-09-01T00:00:00.000Z',
      updatedAt: '2026-09-01T00:00:00.000Z',
    };
    const baseState: AppPersistedState = {
      version: 1,
      profile: {
        id: 'profile-1',
        studentName: 'Vishvam',
        collegeName: 'College',
        department: 'CE',
        semester: 'Semester 5',
        division: 'P',
        batch: 'P1',
        academicYear: '2026-27',
        defaultTargetPercentage: 75,
        onboardingCompleted: true,
        createdAt: '2026-09-01T00:00:00.000Z',
        updatedAt: '2026-09-01T00:00:00.000Z',
      },
      semesters: [sem],
      subjects: [
        {
          id: 'sub-os',
          semesterId: sem.id,
          code: 'CS501',
          name: 'Operating Systems',
          color: '#285900',
          targetPercentage: 75,
          createdAt: '2026-09-01T00:00:00.000Z',
          updatedAt: '2026-09-01T00:00:00.000Z',
        },
      ],
      slots: [],
      attendanceRecords: [
        {
          id: 'att-before',
          semesterId: sem.id,
          subjectId: 'sub-os',
          slotId: 'slot-1',
          date: '2026-09-13',
          status: 'ABSENT',
          slotType: 'lecture',
          markedAt: '2026-09-13T10:00:00.000Z',
          updatedAt: '2026-09-13T10:00:00.000Z',
        },
        {
          id: 'att-on-start',
          semesterId: sem.id,
          subjectId: 'sub-os',
          slotId: 'slot-1',
          date: '2026-09-14',
          status: 'PRESENT',
          slotType: 'lecture',
          markedAt: '2026-09-14T10:00:00.000Z',
          updatedAt: '2026-09-14T10:00:00.000Z',
        },
      ],
      holidays: [],
      exceptions: [],
      settings: { theme: 'light', splitTheoryPractical: true, lowAttendanceAlerts: true },
    };

    const mockPrintOutput = (html: string) => ({
      uri: 'file:///cache/attendanceos-pdf-1/AttendanceOS_Semester_5_Attendance_Report.pdf',
      base64: Buffer.from(html, 'utf8').toString('base64'),
      numberOfPages: 1,
    });
    vi.mocked(Print.printToFileAsync).mockImplementation(async (opts) => mockPrintOutput(opts?.html ?? ''));
    vi.mocked(LegacyFileSystem.getInfoAsync).mockResolvedValue({ exists: true, size: 4096 } as never);

    // 1. Preview resolution generates finalized PDF
    const previewResolved = await resolveSharedReportPdf({
      state: baseState,
      activeSemester: sem,
      todayISO: '2026-09-16',
    });
    await previewPdfDocument(previewResolved.pdf);

    // 2. Share resolution reuses the exact same finalized document & bytes
    const shareResolved = await resolveSharedReportPdf({
      state: baseState,
      activeSemester: sem,
      todayISO: '2026-09-16',
      cachedPdf: previewResolved.pdf,
    });
    await sharePdfDocument(shareResolved.pdf);

    expect(shareResolved.pdf.uri).toBe(previewResolved.pdf.uri);
    expect(shareResolved.pdf.html).toBe(previewResolved.pdf.html);
    expect(shareResolved.pdf.base64).toBe(previewResolved.pdf.base64);
    expect(shareResolved.report.attendance.overall.percentage).toBe(100);
    expect(previewResolved.pdf.html).not.toContain('13 Sept 2026');
    expect(previewResolved.pdf.html).toContain('14 Sept 2026');
    expect(Print.printToFileAsync).toHaveBeenCalledTimes(1);

    // 3. Test F: Mutating settings / attendance invalidates cached PDF cleanly
    const updatedState: AppPersistedState = {
      ...baseState,
      attendanceRecords: [
        ...baseState.attendanceRecords,
        {
          id: 'att-day-2',
          semesterId: sem.id,
          subjectId: 'sub-os',
          slotId: 'slot-1',
          date: '2026-09-15',
          status: 'ABSENT',
          slotType: 'lab',
          markedAt: '2026-09-15T10:00:00.000Z',
          updatedAt: '2026-09-15T10:00:00.000Z',
        },
      ],
    };

    const nextShareResolved = await resolveSharedReportPdf({
      state: updatedState,
      activeSemester: sem,
      todayISO: '2026-09-16',
      cachedPdf: previewResolved.pdf,
    });
    expect(Print.printToFileAsync).toHaveBeenCalledTimes(2);
    expect(nextShareResolved.pdf.html).not.toBe(previewResolved.pdf.html);
    expect(nextShareResolved.pdf.html).toContain('15 Sept 2026');
    expect(nextShareResolved.report.attendance.overall.percentage).toBe(50);

    // 4. Changing user From/To date range filters PDF & calculations cleanly and invalidates previous cache
    const customRangeResolved = await resolveSharedReportPdf({
      state: updatedState,
      activeSemester: sem,
      todayISO: '2026-09-16',
      startDate: '2026-09-15',
      endDate: '2026-09-15',
      cachedPdf: nextShareResolved.pdf,
    });
    expect(Print.printToFileAsync).toHaveBeenCalledTimes(3);
    expect(customRangeResolved.report.reportPeriodLabel).toBe('2026-09-15 – 2026-09-15');
    expect(customRangeResolved.report.attendance.overall.absentCount).toBe(1);
    expect(customRangeResolved.report.attendance.overall.presentCount).toBe(0);
    expect(customRangeResolved.pdf.html).toContain('15 Sept 2026');
    expect(customRangeResolved.pdf.html).not.toContain('14 Sept 2026');
  });

  it('falls back to native Android system print preview when no external PDF viewer handles ACTION_VIEW', async () => {
    mockCanPreview.mockResolvedValueOnce(false);
    const html = '<html><body><h1>ATTENDANCE REPORT</h1></body></html>';
    const msg = await previewPdfDocument({
      uri: 'file:///cache/AttendanceOS_Semester_4_Attendance_Report.pdf',
      html,
      filename: 'AttendanceOS_Semester_4_Attendance_Report.pdf',
    });
    expect(Print.printAsync).toHaveBeenCalledWith({ html });
    expect(msg).toContain('system print preview');
  });
});
