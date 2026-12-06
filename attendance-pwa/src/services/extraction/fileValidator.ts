import type {
  FileValidationResult,
  SupportedTimetableExtension,
  TimetableSourceKind,
} from '@/types';

export const MAX_TIMETABLE_FILE_BYTES = 20 * 1024 * 1024; // 20 MB

const EXTENSION_TO_KIND: Readonly<Record<SupportedTimetableExtension, TimetableSourceKind>> = {
  pdf: 'pdf',
  jpg: 'image',
  jpeg: 'image',
  png: 'image',
  webp: 'image',
};

const MIME_TO_EXTENSION: Readonly<Record<string, SupportedTimetableExtension>> = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpeg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

export const ACCEPTED_TIMETABLE_ACCEPT_ATTR =
  '.pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp';

function extractExtension(fileName: string): string | undefined {
  const parts = fileName.toLowerCase().split('.');
  if (parts.length < 2) {
    return undefined;
  }
  return parts[parts.length - 1];
}

function isSupportedExtension(ext: string | undefined): ext is SupportedTimetableExtension {
  return ext === 'pdf' || ext === 'jpg' || ext === 'jpeg' || ext === 'png' || ext === 'webp';
}

export function validateTimetableFile(file: File | null | undefined): FileValidationResult {
  const warnings: string[] = [];

  if (!file) {
    return {
      isValid: false,
      error: 'Please select a timetable file (PDF, JPG, JPEG, PNG, or WEBP).',
      warnings,
    };
  }

  if (file.size === 0) {
    return {
      isValid: false,
      error: 'The selected file is empty (0 bytes).',
      warnings,
    };
  }

  if (file.size > MAX_TIMETABLE_FILE_BYTES) {
    return {
      isValid: false,
      error: 'File size exceeds the 20 MB limit. Please compress or split the document.',
      warnings,
    };
  }

  const rawExt = extractExtension(file.name);
  const mimeLower = file.type.toLowerCase().trim();
  const mimeExt = mimeLower ? MIME_TO_EXTENSION[mimeLower] : undefined;

  let resolvedExt: SupportedTimetableExtension | undefined;
  if (isSupportedExtension(rawExt)) {
    resolvedExt = rawExt;
  } else if (mimeExt) {
    resolvedExt = mimeExt;
  }

  if (!resolvedExt) {
    return {
      isValid: false,
      error: 'Unsupported file format. Only PDF, JPG, JPEG, PNG, and WEBP files are supported.',
      warnings,
    };
  }

  if (mimeLower && !MIME_TO_EXTENSION[mimeLower]) {
    return {
      isValid: false,
      error: `Unsupported MIME type (${file.type}). Only PDF, JPG, JPEG, PNG, and WEBP are allowed.`,
      warnings,
    };
  }

  if (mimeExt && rawExt && mimeExt !== rawExt && !(mimeExt === 'jpeg' && rawExt === 'jpg')) {
    warnings.push(
      `File extension (.${rawExt}) differs from MIME type (${file.type}). Proceeding using ${mimeExt.toUpperCase()}.`,
    );
  }

  if (file.size < 4 * 1024) {
    warnings.push('File size is very small (< 4 KB); image or scan quality may be low.');
  }

  const kind = EXTENSION_TO_KIND[resolvedExt];

  return {
    isValid: true,
    kind,
    mimeType: file.type || (kind === 'pdf' ? 'application/pdf' : `image/${resolvedExt}`),
    extension: resolvedExt,
    warnings,
  };
}
