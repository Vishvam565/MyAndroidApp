import { File } from 'expo-file-system';
import * as LegacyFileSystem from 'expo-file-system/legacy';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';

import {
  buildAttendanceReport,
  buildAttendanceReportHtml,
  DEFAULT_REPORT_FILTERS,
  type AttendanceReportData,
} from '@/services/attendanceReportPdf';
import type { AppPersistedState, Semester } from '@/types/domain';
import { getTodayISODate } from '@/utils/date';

export interface GeneratedPdfResult {
  uri: string;
  filename: string;
  html: string;
  base64?: string;
  printOnly?: boolean;
  snapshotKey?: string;
}

export function buildReportSnapshotKey(params: {
  report: AttendanceReportData;
  selectedSemesterLabel: string;
  activeSemester: Semester | null;
  profile: AppPersistedState['profile'];
  startDate?: string;
  endDate?: string;
}): string {
  const { report, selectedSemesterLabel, activeSemester, profile } = params;
  return [
    activeSemester?.id ?? 'ALL',
    activeSemester?.startDate ?? '',
    activeSemester?.endDate ?? '',
    params.startDate ?? '',
    params.endDate ?? '',
    selectedSemesterLabel,
    report.reportPeriodLabel,
    report.totalScheduledClasses,
    report.attendance.overall.presentCount,
    report.attendance.overall.absentCount,
    report.attendance.overall.cancelledCount,
    report.attendance.overall.pendingCount,
    report.attendance.subjects
      .map(
        (s) =>
          `${s.subjectId}:${s.subjectCode}:${s.subjectName}:${s.targetPercentage}:${s.overall.presentCount}:${s.overall.absentCount}:${s.overall.cancelledCount}:${s.overall.pendingCount}`,
      )
      .join(','),
    report.sessions.map((s) => `${s.date}:${s.id ?? s.subjectId}:${s.status}`).join(','),
    report.holidays.map((h) => `${h.id}:${h.date}`).join(','),
    report.cancelledEntries.map((c) => `${c.date}:${c.subjectCode}:${c.source}`).join(','),
    profile?.studentName ?? '',
    profile?.department ?? '',
    profile?.division ?? '',
    profile?.batch ?? '',
    profile?.academicYear ?? '',
  ].join('|');
}

/**
 * Single source of truth for resolving/reusing a finalized semester PDF across
 * Preview, Share, Save, and Download so every action outputs the identical document.
 */
export async function resolveSharedReportPdf(params: {
  state: AppPersistedState;
  activeSemester: Semester | null;
  todayISO?: string;
  startDate?: string;
  endDate?: string;
  cachedPdf?: GeneratedPdfResult | null;
  forceFresh?: boolean;
}): Promise<{ pdf: GeneratedPdfResult; report: AttendanceReportData; snapshotKey: string }> {
  const todayISO = params.todayISO ?? getTodayISODate();
  const startDate = params.startDate ?? '';
  const endDate = params.endDate ?? '';
  const report = buildAttendanceReport(
    params.state,
    {
      ...DEFAULT_REPORT_FILTERS,
      semesterId: params.activeSemester?.id ?? 'ALL',
      startDate,
      endDate,
    },
    { todayISO },
  );
  const selectedSemesterLabel =
    params.activeSemester?.name ??
    (params.state.semesters
      .filter((s) => !s.deletedAt)
      .map((s) => s.name)
      .join(', ') ||
      'All Semesters');
  const snapshotKey = buildReportSnapshotKey({
    report,
    selectedSemesterLabel,
    activeSemester: params.activeSemester,
    profile: params.state.profile,
    startDate,
    endDate,
  });

  const cached = params.cachedPdf;
  if (
    !params.forceFresh &&
    cached &&
    !cached.printOnly &&
    cached.snapshotKey === snapshotKey
  ) {
    if (Platform.OS === 'web') {
      return { pdf: cached, report, snapshotKey };
    }
    if (cached.uri) {
      try {
        const info = await LegacyFileSystem.getInfoAsync(cached.uri);
        if (info.exists && (info.size ?? 0) > 0) {
          return { pdf: cached, report, snapshotKey };
        }
      } catch {
        // Fall through to regenerate fresh file if cached URI disappeared.
      }
    }
  }

  const filename = buildSemesterReportFilename(
    params.activeSemester?.name ?? (report.semesterLabels[0] || 'Semester'),
  );
  const html = buildAttendanceReportHtml(report);
  const exported = await generateShareablePdfFile(html, filename);
  return {
    pdf: {
      uri: exported.uri,
      filename: exported.filename,
      html,
      base64: exported.base64,
      snapshotKey,
    },
    report,
    snapshotKey,
  };
}

function ensurePdfFilename(filename: string): string {
  const clean = filename.trim().replace(/[^a-zA-Z0-9._-]+/g, '_').replace(/^_+|_+$/g, '');
  if (!clean) return 'AttendanceOS_Attendance_Report.pdf';
  return clean.toLowerCase().endsWith('.pdf') ? clean : `${clean}.pdf`;
}

export function buildSemesterReportFilename(semesterName?: string | null): string {
  const cleanSem = (semesterName ?? 'All_Semesters')
    .trim()
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40) || 'Semester';
  return `AttendanceOS_${cleanSem}_Attendance_Report.pdf`;
}

/**
 * Safely deletes previously generated temporary AttendanceOS PDF files inside
 * the app's cache directory without touching user-saved StorageAccessFramework files.
 */
export async function cleanupTemporaryPdfFiles(keepUri?: string): Promise<void> {
  if (Platform.OS === 'web' || !LegacyFileSystem.cacheDirectory) return;
  try {
    const entries = await LegacyFileSystem.readDirectoryAsync(LegacyFileSystem.cacheDirectory);
    for (const name of entries) {
      const fullUri = `${LegacyFileSystem.cacheDirectory}${name}`;
      if (keepUri && (fullUri === keepUri || keepUri.startsWith(`${fullUri}/`))) continue;
      if (
        ((name.startsWith('AttendanceOS_') || name.startsWith('attendanceos-')) &&
          name.toLowerCase().endsWith('.pdf')) ||
        name.startsWith('attendanceos-pdf-')
      ) {
        await LegacyFileSystem.deleteAsync(fullUri, { idempotent: true });
      }
    }
  } catch (err) {
    console.warn('[PDF] Temp cache cleanup skipped:', err);
  }
}

/**
 * Generates an A4 PDF file inside Expo's scoped cache directory so Sharing and
 * Preview permissions succeed on Android Expo Go and production builds.
 */
export async function generateShareablePdfFile(
  html: string,
  filename: string,
): Promise<{ uri: string; filename: string; base64?: string }> {
  const finalName = ensurePdfFilename(filename);

  if (Platform.OS === 'web') {
    return { uri: '', filename: finalName };
  }

  let printed: Print.FilePrintResult;
  try {
    printed = await Print.printToFileAsync({
      html,
      width: 595,
      height: 842,
      base64: true,
    });
  } catch (err) {
    console.warn('[PDF] Primary print failed, retrying simplified HTML:', err);
    const simplifiedHtml = html.replace(/@page\s*\{[^}]*@bottom-right[^}]*\}\s*\}/g, '');
    printed = await Print.printToFileAsync({
      html: simplifiedHtml,
      width: 595,
      height: 842,
      base64: true,
    });
  }

  if (!printed.uri && !printed.base64) {
    throw new Error('Could not create a local PDF file on this device.');
  }

  const writePdfTarget = async (destUri: string): Promise<boolean> => {
    try {
      const existing = await LegacyFileSystem.getInfoAsync(destUri);
      if (existing.exists) {
        await LegacyFileSystem.deleteAsync(destUri, { idempotent: true });
      }
      if (printed.base64) {
        await LegacyFileSystem.writeAsStringAsync(destUri, printed.base64, {
          encoding: LegacyFileSystem.EncodingType.Base64,
        });
      } else if (printed.uri) {
        await LegacyFileSystem.copyAsync({
          from: printed.uri,
          to: destUri,
        });
      }
      const copiedInfo = await LegacyFileSystem.getInfoAsync(destUri);
      return Boolean(copiedInfo.exists && (copiedInfo.size ?? 0) > 0);
    } catch {
      return false;
    }
  };

  let targetUri = printed.uri;
  const targetDir = LegacyFileSystem.cacheDirectory ?? LegacyFileSystem.documentDirectory;
  if (targetDir) {
    let destDir = targetDir;
    const canMakeDir =
      Object.prototype.hasOwnProperty.call(LegacyFileSystem, 'makeDirectoryAsync') &&
      typeof LegacyFileSystem.makeDirectoryAsync === 'function';
    if (canMakeDir) {
      const exportDir = `${targetDir}attendanceos-pdf-${Date.now().toString(36)}/`;
      try {
        await LegacyFileSystem.makeDirectoryAsync(exportDir, { intermediates: true });
        destDir = exportDir;
      } catch {
        destDir = targetDir;
      }
    }
    const namedUri = `${destDir}${finalName}`;
    await cleanupTemporaryPdfFiles(namedUri);
    const wroteNested = await writePdfTarget(namedUri);
    if (wroteNested) {
      targetUri = namedUri;
    } else if (destDir !== targetDir) {
      const flatUri = `${targetDir}${finalName}`;
      await cleanupTemporaryPdfFiles(flatUri);
      if (await writePdfTarget(flatUri)) {
        targetUri = flatUri;
      }
    }
  }

  const info = await LegacyFileSystem.getInfoAsync(targetUri);
  if (!info.exists || (info.size ?? 0) === 0) {
    throw new Error('Generated PDF file is empty or unreadable.');
  }

  return { uri: targetUri, filename: finalName, base64: printed.base64 };
}

/**
 * Opens the native share sheet for a generated PDF report on Android/iOS,
 * or opens the Web print/Save-as-PDF dialog on Web.
 */
export async function sharePdfDocument(params: {
  uri?: string;
  html: string;
  filename: string;
  base64?: string;
}): Promise<{ sharedUri: string; message: string }> {
  const finalName = ensurePdfFilename(params.filename);

  if (Platform.OS === 'web') {
    await Print.printAsync({ html: params.html });
    return {
      sharedUri: params.uri ?? '',
      message: 'Browser print/PDF dialog opened. Choose “Save as PDF” to save or share.',
    };
  }

  const available = await Sharing.isAvailableAsync();
  if (!available) {
    throw new Error('Native file sharing is not available on this device.');
  }

  let shareUri = params.uri?.trim() || '';
  if (shareUri) {
    try {
      const info = await LegacyFileSystem.getInfoAsync(shareUri);
      if (!info.exists || (info.size ?? 0) === 0) {
        shareUri = '';
      }
    } catch (err) {
      console.warn('[PDF] Cached PDF unavailable, regenerating:', err);
      shareUri = '';
    }
  }

  if (!shareUri) {
    const generated = await generateShareablePdfFile(params.html, finalName);
    shareUri = generated.uri;
  }

  await Sharing.shareAsync(shareUri, {
    dialogTitle: 'Share AttendanceOS Report',
    mimeType: 'application/pdf',
    UTI: 'com.adobe.pdf',
  });

  return {
    sharedUri: shareUri,
    message: `Opened share sheet for ${finalName}.`,
  };
}

/**
 * Previews a generated PDF natively on Android/iOS or opens print preview on Web.
 */
export async function previewPdfDocument(generatedPdf: GeneratedPdfResult): Promise<string> {
  if (Platform.OS === 'web') {
    await Print.printAsync({ html: generatedPdf.html });
    return 'The browser print preview is open. Choose “Save as PDF” to download.';
  }

  let uriToPreview = generatedPdf.uri?.trim() || '';
  if (uriToPreview) {
    try {
      const info = await LegacyFileSystem.getInfoAsync(uriToPreview);
      if (!info.exists || (info.size ?? 0) === 0) {
        uriToPreview = '';
      }
    } catch {
      uriToPreview = '';
    }
  }
  if (!uriToPreview) {
    const recreated = await generateShareablePdfFile(generatedPdf.html, generatedPdf.filename);
    uriToPreview = recreated.uri;
  }

  try {
    const pdf = new File(uriToPreview);
    if (await pdf.canPreview({ mimeType: 'application/pdf' })) {
      await pdf.preview({ mimeType: 'application/pdf', title: generatedPdf.filename });
      return `Opened PDF preview for ${generatedPdf.filename}.`;
    }
  } catch (err) {
    console.warn('[PDF] External file preview unavailable, falling back to native print preview:', err);
  }

  // Every Android device ships with the built-in system print/PDF preview service,
  // preventing dead-end failures when no standalone 3rd-party PDF viewer is installed.
  await Print.printAsync({ html: generatedPdf.html });
  return `Opened system print preview for ${generatedPdf.filename}.`;
}

/**
 * Saves a generated PDF to a user-selected folder on Android (StorageAccessFramework),
 * invokes native Save-to-Files share sheet on iOS, or Save-as-PDF dialog on Web.
 */
export async function savePdfDocumentToDevice(
  generatedPdf: GeneratedPdfResult,
): Promise<{ message: string; cancelled?: boolean }> {
  if (Platform.OS === 'web') {
    await Print.printAsync({ html: generatedPdf.html });
    return { message: 'Choose “Save as PDF” in the print dialog to save the report.' };
  }

  if (Platform.OS === 'android') {
    let base64Data = generatedPdf.base64;
    if (!base64Data) {
      let sourceUri = generatedPdf.uri;
      if (!sourceUri) {
        const recreated = await generateShareablePdfFile(generatedPdf.html, generatedPdf.filename);
        sourceUri = recreated.uri;
        base64Data = recreated.base64;
      }
      if (!base64Data && sourceUri) {
        try {
          base64Data = await LegacyFileSystem.readAsStringAsync(sourceUri, {
            encoding: LegacyFileSystem.EncodingType.Base64,
          });
        } catch {
          const recreated = await generateShareablePdfFile(generatedPdf.html, generatedPdf.filename);
          base64Data =
            recreated.base64 ??
            (await LegacyFileSystem.readAsStringAsync(recreated.uri, {
              encoding: LegacyFileSystem.EncodingType.Base64,
            }));
        }
      }
    }
    if (!base64Data) {
      throw new Error('Could not read PDF bytes to save.');
    }

    const permission = await LegacyFileSystem.StorageAccessFramework.requestDirectoryPermissionsAsync();
    if (!permission.granted) {
      return {
        cancelled: true,
        message: 'Save cancelled. Choose a folder when prompted to save the PDF.',
      };
    }

    try {
      const destination = await LegacyFileSystem.StorageAccessFramework.createFileAsync(
        permission.directoryUri,
        generatedPdf.filename.replace(/\.pdf$/i, ''),
        'application/pdf',
      );
      await LegacyFileSystem.StorageAccessFramework.writeAsStringAsync(destination, base64Data, {
        encoding: LegacyFileSystem.EncodingType.Base64,
      });
      return { message: `Saved ${generatedPdf.filename}.` };
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      throw new Error(
        msg.toLowerCase().includes('permission') || msg.toLowerCase().includes('security')
          ? 'Could not write to that system folder. Choose a subfolder inside Documents or Downloads.'
          : msg || 'Could not save the PDF to the selected folder.',
      );
    }
  }

  const shared = await sharePdfDocument({
    uri: generatedPdf.uri,
    html: generatedPdf.html,
    filename: generatedPdf.filename,
    base64: generatedPdf.base64,
  });
  return { message: shared.message };
}
