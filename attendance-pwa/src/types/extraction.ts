import type { DayOfWeek, ISOTimestamp } from './domain';

export type TimetableSourceKind = 'pdf' | 'image';

export type SupportedTimetableExtension = 'pdf' | 'jpg' | 'jpeg' | 'png' | 'webp';

export type PageExtractionMode = 'pdf-text' | 'pdf-ocr' | 'image-ocr';

export type DetectedSessionType = 'theory' | 'practical' | 'tutorial' | 'unknown';

export type ImageRotationDegrees = 0 | 90 | 180 | 270;

export interface FileValidationResult {
  isValid: boolean;
  kind?: TimetableSourceKind;
  mimeType?: string;
  extension?: SupportedTimetableExtension;
  error?: string;
  warnings: string[];
}

export interface TextCellBox {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  confidence?: number;
  pageNumber: number;
}

export interface ExtractedTableGrid {
  pageNumber: number;
  source: PageExtractionMode;
  rows: string[][];
  rowBoxes: TextCellBox[][];
  columnCount: number;
}

export interface ParsedTimetableRecord {
  id: string;
  pageNumber: number;
  dayOfWeek: DayOfWeek | null;
  dayLabel?: string;
  startTime: string | null;
  endTime: string | null;
  subjectCode: string | null;
  subjectName: string | null;
  sessionType: DetectedSessionType;
  division: string | null;
  batch: string | null;
  room: string | null;
  faculty?: string | null;
  rawText: string;
  confidence: number;
  warnings: string[];
  needsReview: boolean;
}

export interface PageExtractionDetail {
  pageNumber: number;
  mode: PageExtractionMode;
  rotationApplied: ImageRotationDegrees;
  textItemCount: number;
  ocrConfidence?: number;
  lowQualityDetected: boolean;
  warnings: string[];
}

export interface TimetableExtractionResult {
  providerId: string;
  fileName: string;
  fileSizeBytes: number;
  sourceKind: TimetableSourceKind;
  pageCount: number;
  pages: PageExtractionDetail[];
  records: ParsedTimetableRecord[];
  overallConfidence: number;
  warnings: string[];
  rawTextSummary: string;
  extractedAt: ISOTimestamp;
}

export type ExtractionStage =
  | 'validating'
  | 'previewing'
  | 'extracting-pdf'
  | 'rendering-pages'
  | 'running-ocr'
  | 'parsing-table'
  | 'done';

export interface ExtractionProgress {
  stage: ExtractionStage;
  progress: number;
  message: string;
  currentPage?: number;
  totalPages?: number;
}

export interface TimetablePreviewPage {
  pageNumber: number;
  imageUrl: string;
  width: number;
  height: number;
  hasEmbeddedText?: boolean;
}

export interface TimetableExtractionOptions {
  manualRotation?: ImageRotationDegrees;
  enhanceContrast?: boolean;
  onProgress?: (progress: ExtractionProgress) => void;
}
