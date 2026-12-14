import { File } from 'expo-file-system';
import * as LegacyFileSystem from 'expo-file-system/legacy';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';

export interface GeneratedPdfResult {
  uri: string;
  filename: string;
  html: string;
  base64?: string;
  printOnly?: boolean;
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
      if (
        (name.startsWith('AttendanceOS_') || name.startsWith('attendanceos-')) &&
        name.toLowerCase().endsWith('.pdf')
      ) {
        const fullUri = `${LegacyFileSystem.cacheDirectory}${name}`;
        if (keepUri && fullUri === keepUri) continue;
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

  let targetUri = printed.uri;
  const targetDir = LegacyFileSystem.cacheDirectory ?? LegacyFileSystem.documentDirectory;
  if (targetDir) {
    const namedUri = `${targetDir}${finalName}`;
    await cleanupTemporaryPdfFiles(namedUri);
    try {
      const existingNamed = await LegacyFileSystem.getInfoAsync(namedUri);
      if (existingNamed.exists) {
        await LegacyFileSystem.deleteAsync(namedUri, { idempotent: true });
      }
      if (printed.base64) {
        await LegacyFileSystem.writeAsStringAsync(namedUri, printed.base64, {
          encoding: LegacyFileSystem.EncodingType.Base64,
        });
      } else if (printed.uri) {
        await LegacyFileSystem.copyAsync({
          from: printed.uri,
          to: namedUri,
        });
      }
      const copiedInfo = await LegacyFileSystem.getInfoAsync(namedUri);
      if (copiedInfo.exists && (copiedInfo.size ?? 0) > 0) {
        targetUri = namedUri;
      }
    } catch (err) {
      console.warn('[PDF] Cache write skipped, falling back to print URI:', err);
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

  let uriToPreview = generatedPdf.uri;
  if (!uriToPreview) {
    const recreated = await generateShareablePdfFile(generatedPdf.html, generatedPdf.filename);
    uriToPreview = recreated.uri;
  }

  const pdf = new File(uriToPreview);
  if (!(await pdf.canPreview({ mimeType: 'application/pdf' }))) {
    throw new Error('No PDF viewer is available on this device. Use Share PDF instead.');
  }
  await pdf.preview({ mimeType: 'application/pdf', title: generatedPdf.filename });
  return `Opened PDF preview for ${generatedPdf.filename}.`;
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
        base64Data = await LegacyFileSystem.readAsStringAsync(sourceUri, {
          encoding: LegacyFileSystem.EncodingType.Base64,
        });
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

    const destination = await LegacyFileSystem.StorageAccessFramework.createFileAsync(
      permission.directoryUri,
      generatedPdf.filename.replace(/\.pdf$/i, ''),
      'application/pdf',
    );
    await LegacyFileSystem.StorageAccessFramework.writeAsStringAsync(destination, base64Data, {
      encoding: LegacyFileSystem.EncodingType.Base64,
    });
    return { message: `Saved ${generatedPdf.filename}.` };
  }

  const shared = await sharePdfDocument({
    uri: generatedPdf.uri,
    html: generatedPdf.html,
    filename: generatedPdf.filename,
    base64: generatedPdf.base64,
  });
  return { message: shared.message };
}
