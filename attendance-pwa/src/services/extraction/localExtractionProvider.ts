import type {
  ExtractedTableGrid,
  PageExtractionDetail,
  TimetableExtractionOptions,
  TimetableExtractionResult,
  TimetablePreviewPage,
} from '@/types';

import { validateTimetableFile } from './fileValidator';
import { generateImagePreview, loadImageFromFile, preprocessCanvas } from './imagePreprocessor';
import { runOcrOnCanvas } from './ocrService';
import { extractPdfPages, generatePdfPreviews } from './pdfExtractor';
import type { TimetableExtractionProvider } from './provider';
import { detectTableGrid } from './tableDetector';
import { parseTimetableGrids } from './timetableParser';

export class LocalPdfOcrExtractor implements TimetableExtractionProvider {
  readonly id = 'local-pdf-ocr';
  readonly displayName = 'Local PDF.js + Tesseract OCR';
  readonly supportsOffline = true;

  async generatePreview(
    file: File,
    options: Pick<TimetableExtractionOptions, 'manualRotation'> = {},
  ): Promise<TimetablePreviewPage[]> {
    const validation = validateTimetableFile(file);
    if (!validation.isValid || !validation.kind) {
      throw new Error(validation.error ?? 'Invalid timetable file.');
    }

    if (validation.kind === 'pdf') {
      return generatePdfPreviews(file);
    }

    const page = await generateImagePreview(file, options.manualRotation ?? 0);
    return [page];
  }

  async extract(
    file: File,
    options: TimetableExtractionOptions = {},
  ): Promise<TimetableExtractionResult> {
    options.onProgress?.({
      stage: 'validating',
      progress: 5,
      message: 'Validating timetable file...',
    });

    const validation = validateTimetableFile(file);
    if (!validation.isValid || !validation.kind) {
      throw new Error(validation.error ?? 'Invalid timetable file.');
    }

    const allWarnings: string[] = [...validation.warnings];
    const pageDetails: PageExtractionDetail[] = [];
    const grids: ExtractedTableGrid[] = [];
    const rawTextChunks: string[] = [];

    if (validation.kind === 'pdf') {
      options.onProgress?.({
        stage: 'extracting-pdf',
        progress: 15,
        message: 'Reading PDF pages and embedded text...',
      });

      const pdfPages = await extractPdfPages(file, (currentPage, totalPages) => {
        options.onProgress?.({
          stage: 'extracting-pdf',
          progress: 15 + Math.round((currentPage / Math.max(1, totalPages)) * 25),
          message: `Inspecting PDF page ${currentPage} of ${totalPages}...`,
          currentPage,
          totalPages,
        });
      });

      for (const page of pdfPages) {
        if (page.hasEmbeddedText) {
          const grid = detectTableGrid(page.textBoxes, page.pageNumber, 'pdf-text');
          grids.push(grid);
          const pageRaw = grid.rows.map((r) => r.join(' | ')).join('\n');
          rawTextChunks.push(`--- Page ${page.pageNumber} (PDF Text) ---\n${pageRaw}`);

          pageDetails.push({
            pageNumber: page.pageNumber,
            mode: 'pdf-text',
            rotationApplied: 0,
            textItemCount: page.textBoxes.length,
            lowQualityDetected: false,
            warnings: [],
          });
        } else if (page.ocrCanvas) {
          options.onProgress?.({
            stage: 'rendering-pages',
            progress: 45,
            message: `Page ${page.pageNumber} appears scanned — preparing OCR...`,
            currentPage: page.pageNumber,
            totalPages: pdfPages.length,
          });

          const preprocessed = preprocessCanvas(page.ocrCanvas, {
            rotation: options.manualRotation ?? 0,
            enhanceContrast: options.enhanceContrast ?? true,
          });

          const ocr = await runOcrOnCanvas(preprocessed.canvas, page.pageNumber, {
            manualRotation: options.manualRotation,
            onProgress: (ratio) => {
              options.onProgress?.({
                stage: 'running-ocr',
                progress: 50 + Math.round(ratio * 35),
                message: `Running OCR on scanned PDF page ${page.pageNumber}/${pdfPages.length}...`,
                currentPage: page.pageNumber,
                totalPages: pdfPages.length,
              });
            },
          });

          const grid = detectTableGrid(ocr.boxes, page.pageNumber, 'pdf-ocr');
          grids.push(grid);
          rawTextChunks.push(`--- Page ${page.pageNumber} (OCR) ---\n${ocr.rawText}`);

          const pageWarnings = [...preprocessed.warnings, ...ocr.warnings];
          allWarnings.push(...pageWarnings);

          pageDetails.push({
            pageNumber: page.pageNumber,
            mode: 'pdf-ocr',
            rotationApplied: ocr.rotationApplied,
            textItemCount: ocr.boxes.length,
            ocrConfidence: ocr.confidence,
            lowQualityDetected: preprocessed.lowQualityDetected,
            warnings: pageWarnings,
          });
        }
      }
    } else {
      options.onProgress?.({
        stage: 'previewing',
        progress: 20,
        message: 'Preprocessing image for OCR...',
        currentPage: 1,
        totalPages: 1,
      });

      const image = await loadImageFromFile(file);
      const preprocessed = preprocessCanvas(image, {
        rotation: options.manualRotation ?? 0,
        enhanceContrast: options.enhanceContrast ?? true,
      });

      const ocr = await runOcrOnCanvas(preprocessed.canvas, 1, {
        manualRotation: options.manualRotation,
        onProgress: (ratio) => {
          options.onProgress?.({
            stage: 'running-ocr',
            progress: 30 + Math.round(ratio * 55),
            message: `Running OCR (${Math.round(ratio * 100)}%)...`,
            currentPage: 1,
            totalPages: 1,
          });
        },
      });

      const grid = detectTableGrid(ocr.boxes, 1, 'image-ocr');
      grids.push(grid);
      rawTextChunks.push(ocr.rawText);

      const pageWarnings = [...preprocessed.warnings, ...ocr.warnings];
      allWarnings.push(...pageWarnings);

      pageDetails.push({
        pageNumber: 1,
        mode: 'image-ocr',
        rotationApplied: ocr.rotationApplied,
        textItemCount: ocr.boxes.length,
        ocrConfidence: ocr.confidence,
        lowQualityDetected: preprocessed.lowQualityDetected,
        warnings: pageWarnings,
      });
    }

    options.onProgress?.({
      stage: 'parsing-table',
      progress: 92,
      message: 'Detecting days, times, subjects, and session types...',
    });

    const rawTextSummary = rawTextChunks.join('\n\n').trim();
    const parsed = parseTimetableGrids(grids, rawTextSummary);
    allWarnings.push(...parsed.warnings);

    // Combine parser confidence and OCR confidence conservatively
    const ocrConfidences = pageDetails
      .map((p) => p.ocrConfidence)
      .filter((c): c is number => typeof c === 'number');
    const avgOcrConf =
      ocrConfidences.length > 0
        ? Math.round(ocrConfidences.reduce((a, b) => a + b, 0) / ocrConfidences.length)
        : 95;

    const overallConfidence =
      parsed.records.length > 0
        ? Math.round(
            Math.min(parsed.overallConfidence, (parsed.overallConfidence + avgOcrConf) / 2),
          )
        : 0;

    options.onProgress?.({
      stage: 'done',
      progress: 100,
      message: 'Extraction complete — ready for verification.',
    });

    return {
      providerId: this.id,
      fileName: file.name,
      fileSizeBytes: file.size,
      sourceKind: validation.kind,
      pageCount: pageDetails.length,
      pages: pageDetails,
      records: parsed.records,
      overallConfidence,
      warnings: Array.from(new Set(allWarnings)),
      rawTextSummary,
      extractedAt: new Date().toISOString(),
    };
  }
}

export const defaultTimetableExtractor: TimetableExtractionProvider = new LocalPdfOcrExtractor();
