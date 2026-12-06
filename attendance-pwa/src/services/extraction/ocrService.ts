import { createWorker, OEM, PSM, type Page } from 'tesseract.js';

import type { ImageRotationDegrees, TextCellBox } from '@/types';

import { preprocessCanvas } from './imagePreprocessor';

export interface OcrPageOutput {
  boxes: TextCellBox[];
  rawText: string;
  confidence: number;
  rotationApplied: ImageRotationDegrees;
  warnings: string[];
}

function extractBoxesFromPage(data: Page, pageNumber: number): TextCellBox[] {
  const boxes: TextCellBox[] = [];
  const blocks = data.blocks ?? [];

  for (const block of blocks) {
    for (const paragraph of block.paragraphs) {
      for (const line of paragraph.lines) {
        for (const word of line.words) {
          const text = word.text.trim();
          if (!text) continue;
          const x = word.bbox.x0;
          const y = word.bbox.y0;
          const width = Math.max(2, word.bbox.x1 - word.bbox.x0);
          const height = Math.max(8, word.bbox.y1 - word.bbox.y0);
          boxes.push({
            text,
            x,
            y,
            width,
            height,
            confidence: word.confidence,
            pageNumber,
          });
        }
      }
    }
  }

  return boxes;
}

export async function runOcrOnCanvas(
  sourceCanvas: HTMLCanvasElement,
  pageNumber: number,
  options: {
    manualRotation?: ImageRotationDegrees;
    onProgress?: (progressRatio: number) => void;
  } = {},
): Promise<OcrPageOutput> {
  const warnings: string[] = [];

  let worker: Awaited<ReturnType<typeof createWorker>> | null = null;
  try {
    worker = await createWorker('eng', OEM.LSTM_ONLY, {
      logger: (msg) => {
        if (msg.status === 'recognizing text') {
          options.onProgress?.(msg.progress);
        }
      },
      errorHandler: (err) => {
        warnings.push(
          `OCR worker warning on page ${pageNumber}: ${err instanceof Error ? err.message : String(err)}`,
        );
      },
    });
  } catch (err: unknown) {
    warnings.push(
      `OCR unavailable offline on page ${pageNumber} (${err instanceof Error ? err.message : 'worker load failed'}). Use an embedded-text PDF or manual correction.`,
    );
    return {
      boxes: [],
      rawText: '',
      confidence: 0,
      rotationApplied: options.manualRotation ?? 0,
      warnings,
    };
  }

  try {
    await worker.setParameters({
      preserve_interword_spaces: '1',
      tessedit_pageseg_mode: PSM.AUTO,
    });

    const recognizeCanvas = async (canvas: HTMLCanvasElement) => {
      const result = await worker.recognize(
        canvas,
        { rotateAuto: true },
        { blocks: true, text: true },
      );
      const boxes = extractBoxesFromPage(result.data, pageNumber);
      return {
        boxes,
        rawText: result.data.text ?? '',
        confidence: Math.round(result.data.confidence ?? 0),
      };
    };

    let bestRotation: ImageRotationDegrees = options.manualRotation ?? 0;
    let bestResult = await recognizeCanvas(sourceCanvas);

    // If no manual rotation was requested and OCR looks poor, check 90° / 270° rotated variants.
    if (
      options.manualRotation === undefined &&
      (bestResult.confidence < 45 || bestResult.boxes.length < 5)
    ) {
      for (const candidateRotation of [90, 270] as const) {
        const rotated = preprocessCanvas(sourceCanvas, {
          rotation: candidateRotation,
          enhanceContrast: false,
          maxDimension: 2400,
        });
        const candidate = await recognizeCanvas(rotated.canvas);
        if (
          candidate.boxes.length > bestResult.boxes.length + 2 ||
          (candidate.boxes.length >= bestResult.boxes.length &&
            candidate.confidence > bestResult.confidence + 10)
        ) {
          bestResult = candidate;
          bestRotation = candidateRotation;
        }
      }

      if (bestRotation !== 0) {
        warnings.push(
          `Image appeared rotated; auto-oriented by ${bestRotation}° during OCR. Please verify the parsed result.`,
        );
      }
    }

    if (bestResult.confidence < 65) {
      warnings.push(
        `Low OCR confidence (${bestResult.confidence}%) on page ${pageNumber}. Manual verification is recommended.`,
      );
    }

    if (bestResult.boxes.length === 0 && !bestResult.rawText.trim()) {
      warnings.push(`No readable text could be extracted by OCR on page ${pageNumber}.`);
    }

    return {
      boxes: bestResult.boxes,
      rawText: bestResult.rawText,
      confidence: bestResult.confidence,
      rotationApplied: bestRotation,
      warnings,
    };
  } catch (err: unknown) {
    warnings.push(
      `OCR recognition failed on page ${pageNumber}: ${err instanceof Error ? err.message : 'unexpected OCR error'}.`,
    );
    return {
      boxes: [],
      rawText: '',
      confidence: 0,
      rotationApplied: options.manualRotation ?? 0,
      warnings,
    };
  } finally {
    await worker.terminate().catch(() => undefined);
  }
}
