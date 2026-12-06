import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

import type { TextCellBox, TimetablePreviewPage } from '@/types';

let workerConfigured = false;

export function ensurePdfWorkerConfigured(): void {
  if (workerConfigured) {
    return;
  }
  if (typeof window !== 'undefined' && pdfWorkerUrl) {
    GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
  }
  workerConfigured = true;
}

export interface ExtractedPdfPageData {
  pageNumber: number;
  hasEmbeddedText: boolean;
  textBoxes: TextCellBox[];
  ocrCanvas?: HTMLCanvasElement;
  previewPage: TimetablePreviewPage;
}

interface PdfTextItemLike {
  str?: string;
  transform?: number[];
  width?: number;
  height?: number;
}

const MIN_EMBEDDED_ITEMS = 3;
const MIN_EMBEDDED_CHARS = 30;

export async function generatePdfPreviews(file: File): Promise<TimetablePreviewPage[]> {
  ensurePdfWorkerConfigured();
  const data = await file.arrayBuffer();
  const loadingTask = getDocument({ data });
  const pdf = await loadingTask.promise;
  const previews: TimetablePreviewPage[] = [];

  try {
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
      const page = await pdf.getPage(pageNumber);
      const viewport = page.getViewport({ scale: 1.2 });
      const textContent = await page.getTextContent();
      const nonEmptyText = textContent.items
        .map((item) => ('str' in item ? String((item as PdfTextItemLike).str ?? '').trim() : ''))
        .join('');

      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(viewport.width));
      canvas.height = Math.max(1, Math.round(viewport.height));

      await page.render({ canvas, viewport }).promise;

      previews.push({
        pageNumber,
        imageUrl: canvas.toDataURL('image/png'),
        width: canvas.width,
        height: canvas.height,
        hasEmbeddedText: nonEmptyText.length >= MIN_EMBEDDED_CHARS,
      });
    }
  } finally {
    await loadingTask.destroy();
  }

  return previews;
}

export async function extractPdfPages(
  file: File,
  onPageStart?: (pageNumber: number, totalPages: number) => void,
): Promise<ExtractedPdfPageData[]> {
  ensurePdfWorkerConfigured();
  const data = await file.arrayBuffer();
  const loadingTask = getDocument({ data });
  const pdf = await loadingTask.promise;
  const pages: ExtractedPdfPageData[] = [];

  try {
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
      onPageStart?.(pageNumber, pdf.numPages);
      const page = await pdf.getPage(pageNumber);
      const textViewport = page.getViewport({ scale: 1.0 });
      const textContent = await page.getTextContent();

      const textBoxes: TextCellBox[] = [];
      let totalChars = 0;

      for (const rawItem of textContent.items) {
        if (!('str' in rawItem)) {
          continue;
        }
        const item = rawItem as PdfTextItemLike;
        const text = (item.str ?? '').trim();
        if (!text) {
          continue;
        }

        const transform = item.transform ?? [1, 0, 0, 1, 0, 0];
        const x = transform[4] ?? 0;
        const pdfY = transform[5] ?? 0;
        const height = Math.max(8, Math.abs(item.height ?? transform[3] ?? 10));
        const width = Math.max(4, item.width ?? text.length * 5);
        const topY = Math.max(0, textViewport.height - pdfY - height);

        totalChars += text.length;
        textBoxes.push({
          text,
          x,
          y: topY,
          width,
          height,
          confidence: 98,
          pageNumber,
        });
      }

      const hasEmbeddedText =
        textBoxes.length >= MIN_EMBEDDED_ITEMS && totalChars >= MIN_EMBEDDED_CHARS;

      // Render preview at moderate scale, or high scale if OCR is needed
      const renderScale = hasEmbeddedText ? 1.1 : 2.2;
      const renderViewport = page.getViewport({ scale: renderScale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(renderViewport.width));
      canvas.height = Math.max(1, Math.round(renderViewport.height));

      await page.render({ canvas, viewport: renderViewport }).promise;

      const previewPage: TimetablePreviewPage = {
        pageNumber,
        imageUrl: canvas.toDataURL('image/png'),
        width: canvas.width,
        height: canvas.height,
        hasEmbeddedText,
      };

      pages.push({
        pageNumber,
        hasEmbeddedText,
        textBoxes,
        ocrCanvas: hasEmbeddedText ? undefined : canvas,
        previewPage,
      });
    }
  } finally {
    await loadingTask.destroy();
  }

  return pages;
}
