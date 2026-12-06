import type {
  TimetableExtractionOptions,
  TimetableExtractionResult,
  TimetablePreviewPage,
} from '@/types';

/**
 * Provider abstraction allowing local PDF.js + Tesseract.js extraction
 * or a future Cloud AI provider (Gemini, OpenAI Vision, etc.) to be swapped cleanly.
 */
export interface TimetableExtractionProvider {
  readonly id: string;
  readonly displayName: string;
  readonly supportsOffline: boolean;
  generatePreview(
    file: File,
    options?: Pick<TimetableExtractionOptions, 'manualRotation'>,
  ): Promise<TimetablePreviewPage[]>;
  extract(file: File, options?: TimetableExtractionOptions): Promise<TimetableExtractionResult>;
}
