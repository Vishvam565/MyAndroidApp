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
  savePdfDocumentToDevice,
  sharePdfDocument,
} from '@/services/pdfExportService';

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
    expect(generated.uri).toBe('file:///cache/AttendanceOS_Semester_4_Attendance_Report.pdf');
    expect(Print.printToFileAsync).toHaveBeenCalledWith({
      html,
      width: 595,
      height: 842,
      base64: true,
    });
    expect(LegacyFileSystem.writeAsStringAsync).toHaveBeenCalledWith(
      'file:///cache/AttendanceOS_Semester_4_Attendance_Report.pdf',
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
      'file:///cache/AttendanceOS_Semester_4_Attendance_Report.pdf',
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
});
