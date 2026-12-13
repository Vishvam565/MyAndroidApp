import * as LegacyFileSystem from 'expo-file-system/legacy';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';

export interface GeneratedPdfResult {
  uri: string;
  filename: string;
  html: string;
  printOnly?: boolean;
}

function ensurePdfFilename(filename: string): string {
  const clean = filename.trim().replace(/[^a-zA-Z0-9._-]+/g, '-');
  if (!clean) return 'attendanceos-report.pdf';
  return clean.toLowerCase().endsWith('.pdf') ? clean : `${clean}.pdf`;
}

/**
 * Generates an A4 PDF file in the app cache directory using a readable filename,
 * verifying that the exported file exists and is non-empty before returning.
 */
export async function generateShareablePdfFile(
  html: string,
  filename: string,
): Promise<{ uri: string; filename: string }> {
  const finalName = ensurePdfFilename(filename);

  let printed: Print.FilePrintResult;
  try {
    printed = await Print.printToFileAsync({
      html,
      width: 595,
      height: 842,
    });
  } catch (err) {
    console.warn('[PDF] Primary print failed, retrying simplified HTML:', err);
    // Retry once without @page margin boxes in case Android WebView rejects them.
    const simplifiedHtml = html.replace(/@page\s*\{[^}]*@bottom-right[^}]*\}\s*\}/g, '');
    printed = await Print.printToFileAsync({
      html: simplifiedHtml,
      width: 595,
      height: 842,
    });
  }

  if (!printed.uri) {
    throw new Error('Could not create a local PDF file on this device.');
  }

  let targetUri = printed.uri;
  if (Platform.OS !== 'web' && LegacyFileSystem.cacheDirectory) {
    const namedUri = `${LegacyFileSystem.cacheDirectory}${finalName}`;
    try {
      const existingNamed = await LegacyFileSystem.getInfoAsync(namedUri);
      if (existingNamed.exists) {
        await LegacyFileSystem.deleteAsync(namedUri, { idempotent: true });
      }
      await LegacyFileSystem.copyAsync({
        from: printed.uri,
        to: namedUri,
      });
      const copiedInfo = await LegacyFileSystem.getInfoAsync(namedUri);
      if (copiedInfo.exists && (copiedInfo.size ?? 0) > 0) {
        targetUri = namedUri;
      }
    } catch (err) {
      console.warn('[PDF] Cache rename skipped, falling back to print URI:', err);
      // Fall back to the original Print URI if cache copy fails.
    }
  }

  if (Platform.OS !== 'web') {
    const info = await LegacyFileSystem.getInfoAsync(targetUri);
    if (!info.exists || (info.size ?? 0) === 0) {
      throw new Error('Generated PDF file is empty or unreadable.');
    }
  }

  return { uri: targetUri, filename: finalName };
}

/**
 * Opens the native share sheet for a generated PDF report on Android/iOS,
 * or opens the Web print/share dialog on Web.
 */
export async function sharePdfDocument(params: {
  uri?: string;
  html: string;
  filename: string;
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
